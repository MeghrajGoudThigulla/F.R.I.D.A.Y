// F.R.I.D.A.Y - Currency-Aware Salary Parser & Normalizer (USD, INR/LPA, EUR, GBP)

export type SalaryCurrency = 'USD' | 'INR' | 'EUR' | 'GBP';

export interface ParsedSalaryRange {
  currency: SalaryCurrency;
  minAnnual: number;
  maxAnnual: number;
  rawText: string;
  formatted: string;
}

function parseNumberToken(raw: string): number {
  const clean = raw.replace(/,/g, '').trim().toLowerCase();
  const num = Number.parseFloat(clean.replace(/[kmb]$/i, ''));
  if (!Number.isFinite(num)) return 0;
  if (clean.endsWith('k')) return num * 1_000;
  if (clean.endsWith('m')) return num * 1_000_000;
  if (clean.endsWith('b')) return num * 1_000_000_000;
  return num;
}

export function parseSalaryRange(rawText?: string): ParsedSalaryRange | null {
  if (!rawText) return null;
  const text = rawText.trim();
  if (!text) return null;

  // India LPA format: "18-24 LPA" or "₹18L - ₹24L" or "12 LPA"
  const lpaMatch = text.match(/(?:₹|inr\s*)?(\d+(?:\.\d+)?)\s*(?:[-–—to]+\s*(?:₹|inr\s*)?(\d+(?:\.\d+)?))?\s*(?:lpa|lakhs?\s*(?:per\s*annum|p\.?a\.?)?|l\b)/i);
  if (lpaMatch && (/\blpa\b|\blakhs?\b/i.test(text) || /₹|inr/i.test(text))) {
    const min = Number.parseFloat(lpaMatch[1]) * 100_000;
    const max = lpaMatch[2] ? Number.parseFloat(lpaMatch[2]) * 100_000 : min;
    const fmt = (v: number) => `₹${(v / 100_000).toFixed(v % 100_000 === 0 ? 0 : 1)}L`;
    return {
      currency: 'INR',
      minAnnual: Math.round(min),
      maxAnnual: Math.round(max),
      rawText: text,
      formatted: min === max ? `${fmt(min)}/yr` : `${fmt(min)} – ${fmt(max)}/yr`,
    };
  }

  let currency: SalaryCurrency = 'USD';
  if (/₹|\binr\b|\brs\.?/i.test(text)) currency = 'INR';
  else if (/€|\beur\b/i.test(text)) currency = 'EUR';
  else if (/£|\bgbp\b/i.test(text)) currency = 'GBP';

  const nums = Array.from(text.matchAll(/(\d{1,3}(?:,\d{3})+|\d+(?:\.\d+)?[kKmM]?)/g))
    .map(m => parseNumberToken(m[1]))
    .filter(n => n > 0);

  if (nums.length === 0) return null;

  const isHourly = /\b(?:hr|hour|hourly|\/h)\b/i.test(text);
  const multiplier = isHourly ? 2080 : 1;
  const minAnnual = Math.round(nums[0] * multiplier);
  const maxAnnual = Math.round((nums[1] ?? nums[0]) * multiplier);

  const symbol = currency === 'INR' ? '₹' : currency === 'EUR' ? '€' : currency === 'GBP' ? '£' : '$';
  const fmt = (v: number) => `${symbol}${v.toLocaleString('en-US')}`;

  return {
    currency,
    minAnnual: Math.min(minAnnual, maxAnnual),
    maxAnnual: Math.max(minAnnual, maxAnnual),
    rawText: text,
    formatted: minAnnual === maxAnnual ? `${fmt(minAnnual)}/yr` : `${fmt(Math.min(minAnnual, maxAnnual))} – ${fmt(Math.max(minAnnual, maxAnnual))}/yr`,
  };
}
