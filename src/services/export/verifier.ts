// F.R.I.D.A.Y - Closed-Loop DOCX Verifier
// Extracts compiled DOCX text via mammoth to verify contact info, links, auth, education, and sections.
import mammoth from 'mammoth';
import type { CandidateProfile, EducationEntry, TailoredDocument } from '../../types';
import { ATS_TEMPLATES } from './templates';

export interface DocxVerificationResult {
  passed: boolean;
  nameFound: boolean;
  emailFound: boolean;
  authFound: boolean;
  educationFound: boolean;
  readingOrderValid: boolean;
  warnings: string[];
}

export async function verifyCompiledDocxBlob(
  blob: Blob,
  profile: CandidateProfile,
  tailoredDoc: TailoredDocument,
  options?: { educationEntries?: EducationEntry[] }
): Promise<DocxVerificationResult> {
  const arrayBuffer = await blob.arrayBuffer();
  const nodeBuffer = (globalThis as { Buffer?: { from(ab: ArrayBuffer): unknown } }).Buffer;
  const input = nodeBuffer ? { buffer: nodeBuffer.from(arrayBuffer) } : { arrayBuffer };
  const extracted = await mammoth.extractRawText(input as unknown as { arrayBuffer: ArrayBuffer });
  const text = extracted.value;
  const lower = text.toLowerCase();
  const template = ATS_TEMPLATES[tailoredDoc.templateId] ?? ATS_TEMPLATES.modern_ats;
  const warnings: string[] = [];

  const nameFound = lower.includes(profile.name.toLowerCase());
  if (!nameFound) warnings.push(`DOCX missing candidate name "${profile.name}".`);

  const emailFound = lower.includes(profile.contact.email.toLowerCase());
  if (!emailFound) warnings.push(`DOCX missing contact email "${profile.contact.email}".`);

  const authFound = lower.includes('work authorization:');
  if (!authFound) warnings.push('DOCX missing Work Authorization section.');

  let educationFound = true;
  if (options?.educationEntries && options.educationEntries.length > 0) {
    educationFound = options.educationEntries.every(e => lower.includes(e.institution.toLowerCase()));
    if (!educationFound) warnings.push('DOCX missing one or more education institution entries.');
  }

  let readingOrderValid = true;
  let lastIdx = -1;
  for (const key of template.sectionOrder) {
    const heading = template.sectionTitles[key];
    const idx = text.indexOf(heading);
    if (idx === -1) continue;
    if (idx < lastIdx) {
      readingOrderValid = false;
      warnings.push(`DOCX reading order violation: "${heading}" appeared out of template sequence.`);
    }
    lastIdx = idx;
  }

  const passed = nameFound && emailFound && authFound && educationFound && readingOrderValid;
  return {
    passed,
    nameFound,
    emailFound,
    authFound,
    educationFound,
    readingOrderValid,
    warnings,
  };
}
