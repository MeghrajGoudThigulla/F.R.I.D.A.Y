// F.R.I.D.A.Y - Production Document Studio & Closed-Loop ATS Verifier
// Supports 6 distinct single-column ATS archetypes, US Letter / A4 detection,
// structured experience/education/credential rendering, cover letter export, and SHA-256 versioning.
import { jsPDF } from 'jspdf';
import {
  AlignmentType,
  Document,
  HeadingLevel,
  Packer,
  Paragraph,
  TextRun,
} from 'docx';
import type {
  CandidateProfile,
  CredentialEntry,
  EducationEntry,
  ExperienceEntry,
  ProjectEntry,
  TailoredDocument,
} from '../../types';
import { pdfjsLib } from '../parser/pdfjs';
import {
  ATS_TEMPLATES,
  type ExportSectionKey,
  formatMonthYear,
  type PaperFormat,
  resolvePaperFormat,
} from './templates';

export { ATS_TEMPLATES, formatMonthYear, resolvePaperFormat, type PaperFormat } from './templates';

export interface ExportOptions {
  paperFormat?: 'auto' | PaperFormat;
  jobLocation?: string;
  experienceEntries?: ExperienceEntry[];
  educationEntries?: EducationEntry[];
  credentialEntries?: CredentialEntry[];
  projectEntries?: ProjectEntry[];
}

export interface ExportVerificationResult {
  passed: boolean;
  pageCount: number;
  paperFormat: PaperFormat;
  isWithinPageLimits: boolean;
  contactTextFound: boolean;
  candidateNameFound: boolean;
  readingOrderValid: boolean;
  federalComplianceWarnings: string[];
  warnings: string[];
}

function getContactParts(profile: CandidateProfile): string[] {
  return [
    profile.contact.email,
    profile.contact.phone,
    profile.contact.location,
    profile.contact.linkedin,
    profile.contact.github,
    profile.contact.portfolio,
  ].filter((v): v is string => Boolean(v && v.trim()));
}

function buildCredentialDisplayLines(
  profile: CandidateProfile,
  credentialEntries?: CredentialEntry[]
): string[] {
  if (credentialEntries && credentialEntries.length > 0) {
    return credentialEntries.map(c => {
      const parts = [c.name, c.issuer];
      if (c.licenseNumber) parts.push(`ID: ${c.licenseNumber}`);
      if (c.expiresAt) parts.push(`Exp: ${formatMonthYear(c.expiresAt)}`);
      parts.push(`[${c.status}]`);
      return parts.join(' — ');
    });
  }
  if (profile.licensesAndCertifications.length > 0) {
    return [`Active Credentials: ${profile.licensesAndCertifications.join('  •  ')}`];
  }
  return [];
}

// 1. Generate Single-Column ATS-Compliant PDF across 6 Distinct Archetypes
export function generateAtsPdf(
  profile: CandidateProfile,
  tailoredDoc: TailoredDocument,
  options?: ExportOptions
): jsPDF {
  const template = ATS_TEMPLATES[tailoredDoc.templateId] ?? ATS_TEMPLATES.modern_ats;
  const format = resolvePaperFormat(options?.jobLocation ?? profile.contact.location, options?.paperFormat);
  const doc = new jsPDF({
    unit: 'pt',
    format,
  });

  const margin = 40;
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const maxLineWidth = pageWidth - margin * 2;
  const font = template.fontFamily;
  const [ar, ag, ab] = template.accentRgb;
  const isCentered = template.headerAlignment === 'center';
  const anchorX = isCentered ? pageWidth / 2 : margin;
  const textAlign = isCentered ? 'center' : 'left';
  let cursorY = 48;

  const ensureSpace = (neededPt: number) => {
    if (cursorY + neededPt > pageHeight - 48) {
      doc.addPage(format);
      cursorY = 48;
    }
  };

  const renderSectionHeader = (title: string) => {
    ensureSpace(34);
    doc.setFont(font, 'bold');
    doc.setFontSize(10.5);
    doc.setTextColor(ar, ag, ab);
    doc.text(title, margin, cursorY);
    cursorY += 4;
    doc.setDrawColor(ar, ag, ab);
    doc.setLineWidth(0.6);
    doc.line(margin, cursorY, pageWidth - margin, cursorY);
    cursorY += 13;
  };

  const renderWrappedLines = (text: string, fontSize = 9.5, indent = 0, lineStep = 12.5) => {
    doc.setFont(font, 'normal');
    doc.setFontSize(fontSize);
    doc.setTextColor(40, 40, 40);
    const lines = doc.splitTextToSize(text, maxLineWidth - indent) as string[];
    for (const line of lines) {
      ensureSpace(lineStep + 4);
      doc.text(line, margin + indent, cursorY);
      cursorY += lineStep;
    }
  };

  // Header: Candidate Name
  doc.setFont(font, 'bold');
  doc.setFontSize(template.nameFontSize);
  doc.setTextColor(ar, ag, ab);
  doc.text(profile.name.toUpperCase(), anchorX, cursorY, { align: textAlign });
  cursorY += 17;

  // Contact line (linear single-line reading order)
  doc.setFont(font, 'normal');
  doc.setFontSize(9);
  doc.setTextColor(80, 80, 80);
  const contactLine = getContactParts(profile).join('  |  ');
  doc.text(contactLine, anchorX, cursorY, { align: textAlign });
  cursorY += 14;

  // Target Headline
  doc.setFont(font, 'bold');
  doc.setFontSize(10.5);
  doc.setTextColor(30, 41, 59);
  const headlineLines = doc.splitTextToSize(tailoredDoc.tailoredHeadline, maxLineWidth) as string[];
  for (const line of headlineLines) {
    doc.text(line, anchorX, cursorY, { align: textAlign });
    cursorY += 13;
  }

  doc.setDrawColor(200, 200, 200);
  doc.setLineWidth(0.75);
  doc.line(margin, cursorY, pageWidth - margin, cursorY);
  cursorY += 14;

  const renderSection = (key: ExportSectionKey) => {
    const title = template.sectionTitles[key];

    if (key === 'summary') {
      renderSectionHeader(title);
      renderWrappedLines(tailoredDoc.tailoredSummary);
      cursorY += 9;
      return;
    }

    if (key === 'credentials') {
      const lines = buildCredentialDisplayLines(profile, options?.credentialEntries);
      if (lines.length === 0) return;
      renderSectionHeader(title);
      for (const line of lines) {
        renderWrappedLines(line);
      }
      cursorY += 9;
      return;
    }

    if (key === 'experience') {
      renderSectionHeader(title);

      // Structured experience entries (essential for OPM USAJobs Month/Year dates + hours/week!)
      if (options?.experienceEntries && options.experienceEntries.length > 0) {
        for (const exp of options.experienceEntries) {
          ensureSpace(32);
          doc.setFont(font, 'bold');
          doc.setFontSize(9.5);
          doc.setTextColor(20, 20, 20);
          const dateSpan = `${formatMonthYear(exp.startDate)} - ${formatMonthYear(exp.endDate)}`;
          const metaParts = [dateSpan];
          if (exp.hoursPerWeek) metaParts.push(`${exp.hoursPerWeek} hrs/wk`);
          if (exp.location) metaParts.push(exp.location);
          doc.text(`${exp.title} — ${exp.company}`, margin, cursorY);
          cursorY += 12;

          doc.setFont(font, 'italic');
          doc.setFontSize(8.5);
          doc.setTextColor(80, 80, 80);
          doc.text(metaParts.join('  |  '), margin, cursorY);
          cursorY += 12;

          for (const h of exp.highlights) {
            ensureSpace(16);
            doc.setFont(font, 'bold');
            doc.setFontSize(9.5);
            doc.setTextColor(ar, ag, ab);
            doc.text('•', margin, cursorY);
            renderWrappedLines(h, 9.2, 13, 12);
          }
          cursorY += 6;
        }
      }

      // Tailored bullets (always rendered when present)
      for (const bullet of tailoredDoc.tailoredBullets) {
        ensureSpace(18);
        doc.setFont(font, 'bold');
        doc.setFontSize(9.5);
        doc.setTextColor(ar, ag, ab);
        doc.text('•', margin, cursorY);
        renderWrappedLines(bullet.draft, 9.5, 14, 12.5);
        cursorY += 3;
      }
      cursorY += 6;
      return;
    }

    if (key === 'education') {
      if (!options?.educationEntries || options.educationEntries.length === 0) return;
      renderSectionHeader(title);
      for (const edu of options.educationEntries) {
        ensureSpace(22);
        const degreeLine = [edu.degree, edu.field].filter(Boolean).join(' in ');
        const meta = [edu.institution, edu.graduationDate ? formatMonthYear(edu.graduationDate) : '', edu.gpa ? `GPA: ${edu.gpa}` : '']
          .filter(Boolean)
          .join('  |  ');
        doc.setFont(font, 'bold');
        doc.setFontSize(9.5);
        doc.setTextColor(25, 25, 25);
        doc.text(degreeLine, margin, cursorY);
        cursorY += 12;
        renderWrappedLines(meta, 9, 0, 12);
        cursorY += 3;
      }
      cursorY += 6;
      return;
    }

    if (key === 'projects') {
      if (!options?.projectEntries || options.projectEntries.length === 0) return;
      renderSectionHeader(title);
      for (const proj of options.projectEntries) {
        ensureSpace(24);
        const header = proj.stack.length > 0 ? `${proj.name} (${proj.stack.join(', ')})` : proj.name;
        doc.setFont(font, 'bold');
        doc.setFontSize(9.5);
        doc.setTextColor(25, 25, 25);
        doc.text(header, margin, cursorY);
        cursorY += 12;
        if (proj.url) {
          renderWrappedLines(proj.url, 8.5, 0, 11);
        }
        for (const h of proj.highlights) {
          ensureSpace(15);
          doc.setFont(font, 'bold');
          doc.setFontSize(9.2);
          doc.setTextColor(ar, ag, ab);
          doc.text('•', margin, cursorY);
          renderWrappedLines(h, 9.2, 13, 12);
        }
        cursorY += 4;
      }
      cursorY += 6;
      return;
    }

    if (key === 'auth') {
      renderSectionHeader(title);
      const authParts = [
        `Work Authorization: ${profile.workAuthorization || 'Authorized'}`,
        `Total Verified Experience: ${profile.yearsOfExperience} Years`,
      ];
      if (profile.shiftPreferences) authParts.push(`Shift/Mode: ${profile.shiftPreferences}`);
      if (profile.securityClearance && profile.securityClearance !== 'None') {
        authParts.push(`Clearance: ${profile.securityClearance}`);
      }
      renderWrappedLines(authParts.join('  |  '), 9);
    }
  };

  for (const sectionKey of template.sectionOrder) {
    renderSection(sectionKey);
  }

  return doc;
}

// 2. Closed-Loop ATS Text-Layer Verifier (PRD v3.0 QA-06 & QA-07)
export async function verifyCompiledPdfTextLayer(
  doc: jsPDF,
  profile: CandidateProfile,
  tailoredDoc: TailoredDocument,
  options?: ExportOptions
): Promise<ExportVerificationResult> {
  const paperFormat = resolvePaperFormat(options?.jobLocation ?? profile.contact.location, options?.paperFormat);
  const template = ATS_TEMPLATES[tailoredDoc.templateId] ?? ATS_TEMPLATES.modern_ats;
  const arrayBuffer = doc.output('arraybuffer');
  const pdf = await pdfjsLib.getDocument({ data: arrayBuffer }).promise;
  const totalPages = pdf.numPages;

  let fullExtractedText = '';
  for (let i = 1; i <= totalPages; i++) {
    const page = await pdf.getPage(i);
    const textContent = await page.getTextContent();
    const pageText = textContent.items.map((item: any) => item.str).join(' ');
    fullExtractedText += `${pageText}\n`;
  }

  const warnings: string[] = [];
  const federalWarnings: string[] = [];

  const contactTextFound = fullExtractedText.toLowerCase().includes(profile.contact.email.toLowerCase());
  if (!contactTextFound) {
    warnings.push(`Contact email "${profile.contact.email}" was not found in the extracted PDF text layer.`);
  }

  const candidateNameFound = fullExtractedText.toLowerCase().includes(profile.name.toLowerCase());
  if (!candidateNameFound) {
    warnings.push(`Candidate name "${profile.name}" was not found in the extracted PDF text layer.`);
  }

  // Linear Reading Order verified against the active template's sectionOrder
  let readingOrderValid = true;
  let lastIdx = -1;
  for (const sectionKey of template.sectionOrder) {
    const heading = template.sectionTitles[sectionKey];
    const idx = fullExtractedText.indexOf(heading);
    if (idx === -1) continue;
    if (idx < lastIdx) {
      readingOrderValid = false;
      warnings.push(`Reading order violation: "${heading}" rendered out of template sequence.`);
    }
    lastIdx = idx;
  }

  // Check for replacement garbled glyphs
  if (fullExtractedText.includes('\uFFFD')) {
    warnings.push('Extracted PDF text contains garbled Unicode replacement characters.');
  }

  // Page Count Bounds & OPM Federal Rules
  let isWithinLimits = true;
  if (tailoredDoc.templateId === 'usajobs_federal') {
    if (totalPages > 2) {
      isWithinLimits = false;
      federalWarnings.push(
        `USAJobs federal template limit exceeded: Document is ${totalPages} pages. OPM rules strictly enforce max 2 pages.`
      );
    }
    const hasHoursPerWeek = /\b(?:hours\s+per\s+week|\d+\s*hrs\/wk|\d+\s*hours\/wk)\b/i.test(fullExtractedText);
    if (!hasHoursPerWeek) {
      federalWarnings.push(
        'Federal compliance check: USAJobs resumes require specifying hours per week for past positions.'
      );
    }
    const hasMonthYearDates = /\b(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\s+\d{4}\b/i.test(
      fullExtractedText
    );
    if (!hasMonthYearDates) {
      federalWarnings.push(
        'Federal compliance check: USAJobs resumes require explicit month and year for all experience dates.'
      );
    }
  } else if (totalPages > 2) {
    warnings.push(`Document is ${totalPages} pages. Single or two-page format is recommended for standard ATS parsing.`);
  }

  const passed =
    contactTextFound &&
    candidateNameFound &&
    readingOrderValid &&
    isWithinLimits &&
    federalWarnings.length === 0;

  return {
    passed,
    pageCount: totalPages,
    paperFormat,
    isWithinPageLimits: isWithinLimits,
    contactTextFound,
    candidateNameFound,
    readingOrderValid,
    federalComplianceWarnings: federalWarnings,
    warnings: [...warnings, ...federalWarnings],
  };
}

// 3. Generate Editable ATS-Compliant DOCX (includes links, auth, structured experience & education)
export async function generateAtsDocxBlob(
  profile: CandidateProfile,
  tailoredDoc: TailoredDocument,
  options?: ExportOptions
): Promise<Blob> {
  const template = ATS_TEMPLATES[tailoredDoc.templateId] ?? ATS_TEMPLATES.modern_ats;
  const children: Paragraph[] = [
    new Paragraph({
      text: profile.name.toUpperCase(),
      heading: HeadingLevel.HEADING_1,
      alignment: template.headerAlignment === 'center' ? AlignmentType.CENTER : AlignmentType.LEFT,
    }),
    new Paragraph({
      alignment: template.headerAlignment === 'center' ? AlignmentType.CENTER : AlignmentType.LEFT,
      children: [new TextRun({ text: getContactParts(profile).join(' | '), size: 20 })],
    }),
    new Paragraph({
      alignment: template.headerAlignment === 'center' ? AlignmentType.CENTER : AlignmentType.LEFT,
      children: [new TextRun({ text: tailoredDoc.tailoredHeadline, bold: true, size: 22 })],
    }),
  ];

  for (const key of template.sectionOrder) {
    const title = template.sectionTitles[key];

    if (key === 'summary') {
      children.push(new Paragraph({ text: '' }));
      children.push(new Paragraph({ text: title, heading: HeadingLevel.HEADING_2 }));
      children.push(new Paragraph({ children: [new TextRun({ text: tailoredDoc.tailoredSummary, size: 21 })] }));
    } else if (key === 'credentials') {
      const lines = buildCredentialDisplayLines(profile, options?.credentialEntries);
      if (lines.length === 0) continue;
      children.push(new Paragraph({ text: '' }));
      children.push(new Paragraph({ text: title, heading: HeadingLevel.HEADING_2 }));
      for (const line of lines) {
        children.push(new Paragraph({ children: [new TextRun({ text: line, size: 21 })] }));
      }
    } else if (key === 'experience') {
      children.push(new Paragraph({ text: '' }));
      children.push(new Paragraph({ text: title, heading: HeadingLevel.HEADING_2 }));
      if (options?.experienceEntries?.length) {
        for (const exp of options.experienceEntries) {
          const dateSpan = `${formatMonthYear(exp.startDate)} - ${formatMonthYear(exp.endDate)}`;
          const meta = [dateSpan, exp.hoursPerWeek ? `${exp.hoursPerWeek} hrs/wk` : '', exp.location ?? '']
            .filter(Boolean)
            .join(' | ');
          children.push(
            new Paragraph({
              children: [
                new TextRun({ text: `${exp.title} — ${exp.company}`, bold: true, size: 21 }),
                new TextRun({ text: `  (${meta})`, italics: true, size: 19 }),
              ],
            })
          );
          for (const h of exp.highlights) {
            children.push(new Paragraph({ bullet: { level: 0 }, children: [new TextRun({ text: h, size: 20 })] }));
          }
        }
      }
      for (const bullet of tailoredDoc.tailoredBullets) {
        children.push(
          new Paragraph({ bullet: { level: 0 }, children: [new TextRun({ text: bullet.draft, size: 21 })] })
        );
      }
    } else if (key === 'education' && options?.educationEntries?.length) {
      children.push(new Paragraph({ text: '' }));
      children.push(new Paragraph({ text: title, heading: HeadingLevel.HEADING_2 }));
      for (const edu of options.educationEntries) {
        const line = [
          [edu.degree, edu.field].filter(Boolean).join(' in '),
          edu.institution,
          edu.graduationDate ? formatMonthYear(edu.graduationDate) : '',
          edu.gpa ? `GPA: ${edu.gpa}` : '',
        ]
          .filter(Boolean)
          .join(' | ');
        children.push(new Paragraph({ children: [new TextRun({ text: line, size: 21 })] }));
      }
    } else if (key === 'projects' && options?.projectEntries?.length) {
      children.push(new Paragraph({ text: '' }));
      children.push(new Paragraph({ text: title, heading: HeadingLevel.HEADING_2 }));
      for (const proj of options.projectEntries) {
        children.push(
          new Paragraph({
            children: [
              new TextRun({
                text: proj.stack.length > 0 ? `${proj.name} (${proj.stack.join(', ')})` : proj.name,
                bold: true,
                size: 21,
              }),
              ...(proj.url ? [new TextRun({ text: ` — ${proj.url}`, size: 19 })] : []),
            ],
          })
        );
        for (const h of proj.highlights) {
          children.push(new Paragraph({ bullet: { level: 0 }, children: [new TextRun({ text: h, size: 20 })] }));
        }
      }
    } else if (key === 'auth') {
      children.push(new Paragraph({ text: '' }));
      children.push(new Paragraph({ text: title, heading: HeadingLevel.HEADING_2 }));
      children.push(
        new Paragraph({
          children: [
            new TextRun({
              text: `Work Authorization: ${profile.workAuthorization || 'Authorized'} | Total Verified Experience: ${profile.yearsOfExperience} Years`,
              size: 20,
            }),
          ],
        })
      );
    }
  }

  const doc = new Document({
    sections: [
      {
        properties: {},
        children,
      },
    ],
  });

  return await Packer.toBlob(doc);
}

// 4. Cover Letter PDF & DOCX Export
export function generateCoverLetterPdf(
  profile: CandidateProfile,
  tailoredDoc: TailoredDocument,
  options?: Pick<ExportOptions, 'paperFormat' | 'jobLocation'>
): jsPDF {
  const template = ATS_TEMPLATES[tailoredDoc.templateId] ?? ATS_TEMPLATES.modern_ats;
  const format = resolvePaperFormat(options?.jobLocation ?? profile.contact.location, options?.paperFormat);
  const doc = new jsPDF({ unit: 'pt', format });
  const margin = 48;
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const maxWidth = pageWidth - margin * 2;
  let cursorY = 56;

  doc.setFont(template.fontFamily, 'bold');
  doc.setFontSize(16);
  doc.setTextColor(...template.accentRgb);
  doc.text(profile.name.toUpperCase(), margin, cursorY);
  cursorY += 16;

  doc.setFont(template.fontFamily, 'normal');
  doc.setFontSize(9.5);
  doc.setTextColor(80, 80, 80);
  doc.text(getContactParts(profile).join('  |  '), margin, cursorY);
  cursorY += 12;

  doc.setDrawColor(...template.accentRgb);
  doc.setLineWidth(0.75);
  doc.line(margin, cursorY, pageWidth - margin, cursorY);
  cursorY += 22;

  doc.setFont(template.fontFamily, 'normal');
  doc.setFontSize(10.5);
  doc.setTextColor(35, 35, 35);
  const paragraphs = tailoredDoc.coverLetter.split(/\r?\n/);
  for (const para of paragraphs) {
    if (!para.trim()) {
      cursorY += 10;
      continue;
    }
    const lines = doc.splitTextToSize(para, maxWidth) as string[];
    for (const line of lines) {
      if (cursorY > pageHeight - 52) {
        doc.addPage(format);
        cursorY = 52;
      }
      doc.text(line, margin, cursorY);
      cursorY += 14;
    }
  }

  return doc;
}

export async function generateCoverLetterDocxBlob(
  profile: CandidateProfile,
  tailoredDoc: TailoredDocument
): Promise<Blob> {
  const children: Paragraph[] = [
    new Paragraph({ text: profile.name.toUpperCase(), heading: HeadingLevel.HEADING_1 }),
    new Paragraph({ children: [new TextRun({ text: getContactParts(profile).join(' | '), size: 20 })] }),
    new Paragraph({ text: '' }),
    ...tailoredDoc.coverLetter.split(/\r?\n/).map(line =>
      new Paragraph({
        children: [new TextRun({ text: line, size: 21 })],
      })
    ),
  ];
  return await Packer.toBlob(new Document({ sections: [{ properties: {}, children }] }));
}

// 5. Plain-Text ATS Copy Formatter (Workday / Taleo paste boxes)
export function formatPlainTextResume(
  profile: CandidateProfile,
  tailoredDoc: TailoredDocument,
  options?: ExportOptions
): string {
  const template = ATS_TEMPLATES[tailoredDoc.templateId] ?? ATS_TEMPLATES.modern_ats;
  const out: string[] = [
    profile.name.toUpperCase(),
    getContactParts(profile).join(' | '),
    tailoredDoc.tailoredHeadline,
    '',
  ];

  for (const key of template.sectionOrder) {
    const title = template.sectionTitles[key];
    if (key === 'summary') {
      out.push(title, tailoredDoc.tailoredSummary, '');
    } else if (key === 'credentials') {
      const lines = buildCredentialDisplayLines(profile, options?.credentialEntries);
      if (lines.length) out.push(title, ...lines, '');
    } else if (key === 'experience') {
      out.push(title);
      if (options?.experienceEntries?.length) {
        for (const exp of options.experienceEntries) {
          out.push(
            `${exp.title} — ${exp.company} (${formatMonthYear(exp.startDate)} - ${formatMonthYear(exp.endDate)}${exp.hoursPerWeek ? `, ${exp.hoursPerWeek} hrs/wk` : ''})`
          );
          for (const h of exp.highlights) out.push(`- ${h}`);
        }
      }
      for (const b of tailoredDoc.tailoredBullets) out.push(`- ${b.draft}`);
      out.push('');
    } else if (key === 'education' && options?.educationEntries?.length) {
      out.push(title);
      for (const edu of options.educationEntries) {
        out.push(`${edu.degree}${edu.field ? ` in ${edu.field}` : ''} — ${edu.institution}`);
      }
      out.push('');
    } else if (key === 'projects' && options?.projectEntries?.length) {
      out.push(title);
      for (const p of options.projectEntries) {
        out.push(`${p.name}${p.url ? ` (${p.url})` : ''}`);
        for (const h of p.highlights) out.push(`- ${h}`);
      }
      out.push('');
    } else if (key === 'auth') {
      out.push(
        title,
        `Work Authorization: ${profile.workAuthorization || 'Authorized'} | Total Verified Experience: ${profile.yearsOfExperience} Years`,
        ''
      );
    }
  }
  return out.join('\n').trim();
}

// 6. Deterministic SHA-256 Resume Snapshot Hash (stored on ApplicationRecord)
export async function computeResumeVersionHash(
  profile: CandidateProfile,
  tailoredDoc: TailoredDocument
): Promise<string> {
  const canonical = JSON.stringify({
    profileName: profile.name,
    email: profile.contact.email,
    templateId: tailoredDoc.templateId,
    headline: tailoredDoc.tailoredHeadline,
    summary: tailoredDoc.tailoredSummary,
    bullets: tailoredDoc.tailoredBullets.map(b => b.draft),
    workAuth: profile.workAuthorization,
    certs: profile.licensesAndCertifications,
  });
  const digest = await globalThis.crypto.subtle.digest('SHA-256', new TextEncoder().encode(canonical));
  return Array.from(new Uint8Array(digest))
    .map(b => b.toString(16).padStart(2, '0'))
    .join('');
}

// Helper to trigger browser download of PDF
export function downloadPdf(doc: jsPDF, filename: string): void {
  doc.save(filename);
}

// Helper to trigger browser download of Blob
export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
