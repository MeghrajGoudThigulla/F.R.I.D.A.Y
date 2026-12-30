// F.R.I.D.A.Y - 6 Distinct Single-Column ATS Document Templates & Paper-Size Intelligence
import type { TailoredDocument } from '../../../types';

export type TemplateId = TailoredDocument['templateId'];
export type PaperFormat = 'letter' | 'a4';

export type ExportSectionKey =
  | 'summary'
  | 'credentials'
  | 'experience'
  | 'education'
  | 'projects'
  | 'auth';

export interface TemplateConfig {
  id: TemplateId;
  displayName: string;
  fontFamily: 'helvetica' | 'times' | 'courier';
  accentRgb: [number, number, number];
  nameFontSize: number;
  headerAlignment: 'left' | 'center';
  maxPagesRecommended: number;
  strictMaxPages?: number;
  sectionOrder: ExportSectionKey[];
  sectionTitles: Record<ExportSectionKey, string>;
}

export const ATS_TEMPLATES: Record<TemplateId, TemplateConfig> = {
  modern_ats: {
    id: 'modern_ats',
    displayName: 'Modern ATS (Software & Data)',
    fontFamily: 'helvetica',
    accentRgb: [15, 23, 42],
    nameFontSize: 18,
    headerAlignment: 'left',
    maxPagesRecommended: 2,
    sectionOrder: ['summary', 'experience', 'projects', 'credentials', 'education', 'auth'],
    sectionTitles: {
      summary: 'PROFESSIONAL SUMMARY',
      credentials: 'LICENSES, CERTIFICATIONS & AUTHORIZATIONS',
      experience: 'VERIFIED EXPERIENCE & TARGETED ACCOMPLISHMENTS',
      projects: 'SELECTED TECHNICAL PROJECTS',
      education: 'EDUCATION',
      auth: 'WORK AUTHORIZATION & OPERATIONAL PARAMETERS',
    },
  },
  clinical_cv: {
    id: 'clinical_cv',
    displayName: 'Clinical CV (Healthcare & Nursing)',
    fontFamily: 'helvetica',
    accentRgb: [13, 148, 136],
    nameFontSize: 17,
    headerAlignment: 'left',
    maxPagesRecommended: 2,
    sectionOrder: ['summary', 'credentials', 'experience', 'education', 'projects', 'auth'],
    sectionTitles: {
      summary: 'PROFESSIONAL SUMMARY',
      credentials: 'ACTIVE LICENSES & CLINICAL CERTIFICATIONS',
      experience: 'VERIFIED EXPERIENCE & CLINICAL ACCOMPLISHMENTS',
      projects: 'QUALITY & PRECEPTOR INITIATIVES',
      education: 'EDUCATION & CLINICAL TRAINING',
      auth: 'WORK AUTHORIZATION & OPERATIONAL PARAMETERS',
    },
  },
  trades_ticket: {
    id: 'trades_ticket',
    displayName: 'Trades Ticket (1-Page Spec Sheet)',
    fontFamily: 'helvetica',
    accentRgb: [180, 83, 9],
    nameFontSize: 17,
    headerAlignment: 'left',
    maxPagesRecommended: 1,
    sectionOrder: ['credentials', 'summary', 'experience', 'education', 'projects', 'auth'],
    sectionTitles: {
      summary: 'PROFESSIONAL SUMMARY',
      credentials: 'LICENSES, TICKETS & SAFETY CERTIFICATIONS',
      experience: 'VERIFIED EXPERIENCE & FIELD ACCOMPLISHMENTS',
      projects: 'EQUIPMENT & KEY INSTALLATIONS',
      education: 'TRADE SCHOOL & APPRENTICESHIP',
      auth: 'WORK AUTHORIZATION & OPERATIONAL PARAMETERS',
    },
  },
  usajobs_federal: {
    id: 'usajobs_federal',
    displayName: 'USAJobs Federal (OPM 2-Page Max)',
    fontFamily: 'times',
    accentRgb: [30, 58, 138],
    nameFontSize: 16,
    headerAlignment: 'left',
    maxPagesRecommended: 2,
    strictMaxPages: 2,
    sectionOrder: ['summary', 'experience', 'education', 'credentials', 'projects', 'auth'],
    sectionTitles: {
      summary: 'PROFESSIONAL SUMMARY',
      credentials: 'LICENSES, CERTIFICATIONS & CLEARANCES',
      experience: 'VERIFIED EXPERIENCE & FEDERAL WORK HISTORY',
      projects: 'MAJOR PROGRAMS & GRANTS',
      education: 'EDUCATION',
      auth: 'WORK AUTHORIZATION & OPERATIONAL PARAMETERS',
    },
  },
  executive_finance: {
    id: 'executive_finance',
    displayName: 'Executive Brief (Finance & Legal)',
    fontFamily: 'times',
    accentRgb: [30, 41, 59],
    nameFontSize: 19,
    headerAlignment: 'center',
    maxPagesRecommended: 2,
    sectionOrder: ['summary', 'experience', 'credentials', 'education', 'projects', 'auth'],
    sectionTitles: {
      summary: 'PROFESSIONAL SUMMARY',
      credentials: 'BAR ADMISSIONS, LICENSES & CERTIFICATIONS',
      experience: 'VERIFIED EXPERIENCE & DEAL/AUDIT ACCOMPLISHMENTS',
      projects: 'NOTABLE ENGAGEMENTS',
      education: 'EDUCATION',
      auth: 'WORK AUTHORIZATION & OPERATIONAL PARAMETERS',
    },
  },
  creative_portfolio: {
    id: 'creative_portfolio',
    displayName: 'Creative ATS (Portfolio & Marketing)',
    fontFamily: 'helvetica',
    accentRgb: [79, 70, 229],
    nameFontSize: 20,
    headerAlignment: 'left',
    maxPagesRecommended: 2,
    sectionOrder: ['summary', 'projects', 'experience', 'credentials', 'education', 'auth'],
    sectionTitles: {
      summary: 'PROFESSIONAL SUMMARY',
      credentials: 'TOOLS, PLATFORMS & CERTIFICATIONS',
      experience: 'VERIFIED EXPERIENCE & CAMPAIGN ACCOMPLISHMENTS',
      projects: 'SELECTED PORTFOLIO & CASE STUDIES',
      education: 'EDUCATION',
      auth: 'WORK AUTHORIZATION & OPERATIONAL PARAMETERS',
    },
  },
};

const MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export function formatMonthYear(dateStr?: string | null): string {
  if (!dateStr) return 'Present';
  const match = dateStr.trim().match(/^(\d{4})(?:-(\d{1,2}))?$/);
  if (!match) return dateStr.trim();
  const year = match[1];
  if (!match[2]) return year;
  const monthIdx = Math.max(0, Math.min(11, Number.parseInt(match[2], 10) - 1));
  return `${MONTH_NAMES[monthIdx]} ${year}`;
}

/**
 * Automatically selects US Letter for US/Canada roles and A4 for India/EU/UK/APAC roles.
 */
export function resolvePaperFormat(locationText?: string, override?: 'auto' | PaperFormat): PaperFormat {
  if (override === 'letter' || override === 'a4') return override;
  const loc = (locationText ?? '').toLowerCase();
  if (/\b(united\s+states|u\.?s\.?a?\.?|canada|toronto|vancouver|austin|new\s+york|san\s+francisco|seattle|chicago|boston|denver|dallas|tx|ca|ny|wa|il|ma|co|fl)\b/.test(loc)) {
    return 'letter';
  }
  if (/\b(india|bengaluru|bangalore|hyderabad|mumbai|delhi|pune|chennai|noida|gurgaon|uk|united\s+kingdom|london|eu|europe|germany|berlin|france|paris|ireland|dublin|netherlands|amsterdam|australia|sydney|melbourne|singapore|apac)\b/.test(loc)) {
    return 'a4';
  }
  return 'letter';
}
