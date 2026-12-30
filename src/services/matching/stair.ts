// F.R.I.D.A.Y - STAIR 2.0 Structural Zone Parser & Weighting (ported from personal-job-agent)
// Weights skills by where they appear in the JD: TITLE (3x) > REQUIRED (2x) > RESPONSIBILITIES (1.5x) > PREFERRED (0.75x).

export type JdZone = 'TITLE' | 'REQUIRED' | 'RESPONSIBILITIES' | 'PREFERRED';

export const STAIR_ZONE_WEIGHTS: Record<JdZone, number> = {
  TITLE: 3.0,
  REQUIRED: 2.0,
  RESPONSIBILITIES: 1.5,
  PREFERRED: 0.75,
};

export interface ParsedJdZones {
  TITLE: string;
  REQUIRED: string;
  RESPONSIBILITIES: string;
  PREFERRED: string;
}

const PREFERRED_HEADER = /^(?:preferred|nice\s+to\s+have|bonus|plus|desirable|optional)\b/i;
const REQUIRED_HEADER = /^(?:requirements?|required|qualifications?|must\s+have|minimum\s+qualifications?|basic\s+qualifications?|what\s+we(?:'re|\s+are)\s+looking\s+for)\b/i;
const RESPONSIBILITIES_HEADER = /^(?:responsibilities|what\s+you(?:'ll|\s+will)\s+do|role|duties|about\s+the\s+role|day\s+to\s+day)\b/i;

export function parseJdIntoZones(title: string, description: string): ParsedJdZones {
  const buckets: Record<Exclude<JdZone, 'TITLE'>, string[]> = {
    REQUIRED: [],
    RESPONSIBILITIES: [],
    PREFERRED: [],
  };

  let current: Exclude<JdZone, 'TITLE'> = 'REQUIRED';
  const lines = description.split(/\r?\n/);

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;

    const cleanedHeader = line.replace(/[:\-–—]+$/, '').trim();
    if (cleanedHeader.length <= 45) {
      if (PREFERRED_HEADER.test(cleanedHeader)) {
        current = 'PREFERRED';
        continue;
      }
      if (REQUIRED_HEADER.test(cleanedHeader)) {
        current = 'REQUIRED';
        continue;
      }
      if (RESPONSIBILITIES_HEADER.test(cleanedHeader)) {
        current = 'RESPONSIBILITIES';
        continue;
      }
    }

    buckets[current].push(line);
  }

  return {
    TITLE: title.trim(),
    REQUIRED: buckets.REQUIRED.join('\n'),
    RESPONSIBILITIES: buckets.RESPONSIBILITIES.join('\n'),
    PREFERRED: buckets.PREFERRED.join('\n'),
  };
}
