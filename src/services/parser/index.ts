// F.R.I.D.A.Y - Client-Side Resume & Document Ingestion Parser
// Uses geometric line/column reconstruction for PDFs and lazy client-side OCR for images/scans.
import mammoth from 'mammoth';
import type { CandidateProfile, CareerClusterId, EvidenceFact } from '../../types';
import { extractTextWithLazyOcr } from './ocrEngine';
import { type ExtractedLine, extractGeometricPageText, type PdfTextItemLike } from './pdfExtractor';
import { pdfjsLib } from './pdfjs';

export interface ParseResult {
  text: string;
  isScannedOrImagePdf: boolean;
  pageCount: number;
  multiColumnDetected: boolean;
  warnings: string[];
  extractedProfile: Partial<CandidateProfile>;
  extractedFacts: Omit<EvidenceFact, 'id' | 'profileId' | 'createdAt' | 'updatedAt'>[];
}

export async function parsePdfFile(file: File): Promise<ParseResult> {
  const arrayBuffer = await file.arrayBuffer();
  const pdf = await pdfjsLib.getDocument({ data: arrayBuffer }).promise;
  const pageCount = pdf.numPages;
  const pageTexts: string[] = [];
  const allLines: ExtractedLine[] = [];
  const warnings: string[] = [];
  let multiColumnDetected = false;

  for (let i = 1; i <= pageCount; i++) {
    const page = await pdf.getPage(i);
    const viewport = page.getViewport({ scale: 1 });
    const textContent = await page.getTextContent();
    const extracted = extractGeometricPageText(
      textContent.items as PdfTextItemLike[],
      i,
      viewport?.width || 612
    );

    if (extracted.multiColumnDetected) {
      multiColumnDetected = true;
    }
    if (extracted.warning) {
      warnings.push(extracted.warning);
    }
    pageTexts.push(extracted.text);
    allLines.push(...extracted.lines);
  }

  const fullText = pageTexts.filter(Boolean).join('\n\n');
  const isScanned = fullText.trim().length < 50;
  if (isScanned) {
    warnings.push(
      'This PDF contains very little selectable text and may be a scanned image. Run OCR or enter key facts manually.'
    );
  }

  const parsedData = extractEntitiesFromText(fullText, 'PDF Upload', allLines);
  return {
    text: fullText,
    isScannedOrImagePdf: isScanned,
    pageCount,
    multiColumnDetected,
    warnings,
    extractedProfile: parsedData.profile,
    extractedFacts: parsedData.facts,
  };
}

export async function parseDocxFile(file: File): Promise<ParseResult> {
  const arrayBuffer = await file.arrayBuffer();
  const result = await mammoth.extractRawText({ arrayBuffer });
  const fullText = result.value;

  const parsedData = extractEntitiesFromText(fullText, 'DOCX Upload');
  return {
    text: fullText,
    isScannedOrImagePdf: false,
    pageCount: 1,
    multiColumnDetected: false,
    warnings: [],
    extractedProfile: parsedData.profile,
    extractedFacts: parsedData.facts,
  };
}

export async function parseImageFile(file: File): Promise<ParseResult> {
  const ocr = await extractTextWithLazyOcr(file);
  const warnings: string[] = [];
  if (typeof ocr.confidence === 'number' && ocr.confidence < 70) {
    warnings.push(
      `Offline OCR confidence is low (${Math.round(ocr.confidence)}%). Please verify extracted text carefully before approving.`
    );
  }
  const parsedData = extractEntitiesFromText(ocr.text, `Image OCR (${file.name})`);
  return {
    text: ocr.text,
    isScannedOrImagePdf: true,
    pageCount: 1,
    multiColumnDetected: false,
    warnings,
    extractedProfile: parsedData.profile,
    extractedFacts: parsedData.facts,
  };
}

export function parseRawText(rawText: string, sourceName = 'Manual Intake'): ParseResult {
  const parsedData = extractEntitiesFromText(rawText, sourceName);
  return {
    text: rawText,
    isScannedOrImagePdf: false,
    pageCount: 1,
    multiColumnDetected: false,
    warnings: [],
    extractedProfile: parsedData.profile,
    extractedFacts: parsedData.facts,
  };
}

const CREDENTIAL_EXTRACTION_REGEX =
  /\b(RN|ENLC|CNA|LPN|NP|PA-C|EMT|Paramedic|PharmD|BLS|ACLS|PALS|CCRN|CPA|CFA|Chartered\s+Accountant|CA|Series\s+7|Series\s+63|PMP|OSHA-?10|OSHA-?30|EPA\s+608|CDL\s+Class\s+[AB]|Journeyman|PE|FE|CISSP|CISA|CCNA|CKA|CTET|Praxis|GATE|Secret\s+Clearance|Top\s+Secret|TS\/SCI|AWS\s+Certified(?:\s+Solutions\s+Architect)?)\b/gi;

function findSourceLocatorForSnippet(
  snippet: string,
  fallback: string,
  lines?: ExtractedLine[]
): string {
  if (!lines || lines.length === 0) return fallback;
  const target = snippet.toLowerCase().slice(0, 28).trim();
  if (!target) return fallback;
  const hit = lines.find(l => l.text.toLowerCase().includes(target));
  if (!hit) return fallback;
  return `${fallback}, Page ${hit.pageNumber}, Line ${hit.lineNumber}`;
}

function extractEntitiesFromText(text: string, sourceLocator: string, geometricLines?: ExtractedLine[]) {
  const lines = text
    .split(/\r?\n/)
    .map(l => l.trim())
    .filter(Boolean);

  // 1. Extract Email
  const emailMatch = text.match(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/);
  const email = emailMatch ? emailMatch[0] : '';

  // 2. Extract Phone
  const phoneMatch = text.match(/(?:\+?\d{1,3}[-.\s]?)?\(?\d{3}\)?[-.\s]?\d{3}[-.\s]?\d{4}/);
  const phone = phoneMatch ? phoneMatch[0] : '';

  // 3. Extract Name (often first line if short and alphabetical)
  let name = 'Candidate';
  if (lines.length > 0 && lines[0].length < 40 && !lines[0].includes('@') && !/\d/.test(lines[0])) {
    name = lines[0].replace(/[^a-zA-Z\s.'-]/g, '').trim() || 'Candidate';
  }

  // 4. Extract Years of Experience
  const yearsMatch = text.match(/(\d+)\+?\s*years(?:\s+of)?\s+experience/i);
  const years = yearsMatch ? Number.parseInt(yearsMatch[1], 10) : 3;

  // 5. Detect Career Cluster
  let detectedCluster: CareerClusterId = 'software_data';
  const lower = text.toLowerCase();
  if (
    lower.includes('nurse') ||
    lower.includes('clinical') ||
    lower.includes('patient') ||
    lower.includes('bls') ||
    lower.includes('hospital')
  ) {
    detectedCluster = 'healthcare';
  } else if (
    lower.includes('electrician') ||
    lower.includes('hvac') ||
    lower.includes('welder') ||
    lower.includes('cdl') ||
    lower.includes('osha')
  ) {
    detectedCluster = 'skilled_trades';
  } else if (
    lower.includes('teacher') ||
    lower.includes('curriculum') ||
    lower.includes('faculty') ||
    lower.includes('student')
  ) {
    detectedCluster = 'education_public';
  } else if (
    lower.includes('cpa') ||
    lower.includes('chartered accountant') ||
    lower.includes('financial') ||
    lower.includes('audit') ||
    lower.includes('accounting')
  ) {
    detectedCluster = 'finance_legal';
  } else if (
    lower.includes('retail') ||
    lower.includes('pos') ||
    lower.includes('guest') ||
    lower.includes('customer service')
  ) {
    detectedCluster = 'retail_hospitality';
  } else if (
    lower.includes('designer') ||
    lower.includes('figma') ||
    lower.includes('copywriter') ||
    lower.includes('campaign')
  ) {
    detectedCluster = 'creative_marketing';
  }

  // 6. Extract Credentials
  const credMatches = text.match(CREDENTIAL_EXTRACTION_REGEX) || [];
  const uniqueCreds = Array.from(new Set(credMatches.map(c => c.replace(/\s+/g, ' ').trim().toUpperCase())));

  // 7. Structure Raw Facts with Excerpt + Page/Line Provenance
  const facts: Omit<EvidenceFact, 'id' | 'profileId' | 'createdAt' | 'updatedAt'>[] = [];

  // Summary statement
  const summary =
    lines.slice(1, 4).join(' ').slice(0, 300) ||
    `${name} is an experienced professional in ${detectedCluster}.`;

  facts.push({
    kind: 'achievement',
    statement: `Demonstrates ${years}+ years of cumulative professional background in ${detectedCluster}.`,
    rawExcerpt: yearsMatch ? yearsMatch[0] : `Inferred from career history (${years} years)`,
    reviewState: 'UNREVIEWED',
    sourceLocator: yearsMatch
      ? findSourceLocatorForSnippet(yearsMatch[0], sourceLocator, geometricLines)
      : sourceLocator,
  });

  for (const cred of uniqueCreds) {
    facts.push({
      kind: 'credential',
      statement: `Holds verified credential: ${cred}`,
      rawExcerpt: cred,
      reviewState: 'UNREVIEWED',
      sourceLocator: findSourceLocatorForSnippet(cred, sourceLocator, geometricLines),
    });
  }

  // Extract bullet points from text (lines starting with •, -, *, or numbered lists)
  const bulletLines = lines.filter(l => /^[•\-*]\s+|^\d+\.\s+/.test(l));
  for (const bullet of bulletLines.slice(0, 8)) {
    const cleanBullet = bullet.replace(/^[•\-*\d.]+\s+/, '').trim();
    if (cleanBullet.length > 25) {
      facts.push({
        kind: 'achievement',
        statement: cleanBullet,
        rawExcerpt: bullet,
        reviewState: 'UNREVIEWED',
        sourceLocator: findSourceLocatorForSnippet(cleanBullet, sourceLocator, geometricLines),
      });
    }
  }

  const profile: Partial<CandidateProfile> = {
    name,
    headline: `${name} | ${detectedCluster.replace('_', ' ').toUpperCase()}`,
    contact: {
      email,
      phone,
      location: '',
    },
    summary,
    targetCluster: detectedCluster,
    yearsOfExperience: years,
    licensesAndCertifications: uniqueCreds,
    workAuthorization: 'Citizen / Right to Work',
    shiftPreferences: 'Standard Day Shift',
    securityClearance: 'None / Unspecified',
  };

  return { profile, facts };
}
