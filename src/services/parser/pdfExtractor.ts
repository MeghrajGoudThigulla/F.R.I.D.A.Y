// F.R.I.D.A.Y - Line- & Column-Aware Geometric PDF Text Extractor
// Preserves real newlines, headings, bullet boundaries, and page/line provenance.

export interface PdfTextItemLike {
  str?: string;
  transform?: number[];
  width?: number;
  height?: number;
}

export interface ExtractedLine {
  pageNumber: number;
  lineNumber: number;
  text: string;
  column: 'single' | 'left' | 'right';
  section?: string;
}

export interface GeometricPageResult {
  pageNumber: number;
  text: string;
  lines: ExtractedLine[];
  headings: string[];
  multiColumnDetected: boolean;
  warning?: string;
}

interface PositionedToken {
  str: string;
  x: number;
  y: number;
  right: number;
}

const Y_LINE_TOLERANCE_PT = 2.0;

const HEADING_REGEX =
  /^(?:summary|professional summary|objective|experience|work experience|employment|employment history|education|skills|technical skills|core competencies|certifications|licenses|licenses\s*&\s*certifications|credentials|projects|selected projects|publications|awards|languages|volunteer)$/i;

function isSectionHeading(lineText: string): boolean {
  const cleaned = lineText.replace(/[:\-–—]+$/, '').trim();
  if (!cleaned || cleaned.length > 48) return false;
  if (HEADING_REGEX.test(cleaned)) return true;
  // Short ALL-CAPS headings like "CLINICAL EXPERIENCE"
  return /^[A-Z][A-Z\s&/]{2,36}$/.test(cleaned) && cleaned.split(/\s+/).length <= 4;
}

function groupTokensIntoLines(
  tokens: PositionedToken[],
  pageNumber: number,
  column: ExtractedLine['column']
): { text: string; column: ExtractedLine['column']; pageNumber: number }[] {
  if (tokens.length === 0) return [];

  // Sort top-to-bottom (PDF Y grows upward), then left-to-right
  const sorted = [...tokens].sort((a, b) => {
    if (Math.abs(b.y - a.y) > Y_LINE_TOLERANCE_PT) return b.y - a.y;
    return a.x - b.x;
  });

  const rows: PositionedToken[][] = [];
  for (const token of sorted) {
    const lastRow = rows[rows.length - 1];
    if (lastRow && Math.abs(lastRow[0].y - token.y) <= Y_LINE_TOLERANCE_PT) {
      lastRow.push(token);
    } else {
      rows.push([token]);
    }
  }

  return rows
    .map(row => {
      row.sort((a, b) => a.x - b.x);
      let joined = '';
      let prevRight = 0;
      for (let i = 0; i < row.length; i++) {
        const t = row[i];
        if (i === 0) {
          joined = t.str;
        } else {
          const gap = t.x - prevRight;
          if (gap > 1.5 && !joined.endsWith(' ') && !t.str.startsWith(' ')) {
            joined += ' ';
          }
          joined += t.str;
        }
        prevRight = Math.max(prevRight, t.right);
      }
      return {
        pageNumber,
        column,
        text: joined.replace(/\s+/g, ' ').trim(),
      };
    })
    .filter(r => r.text.length > 0);
}

/**
 * Detects a two-column resume layout by searching candidate gutter X coordinates
 * between 30% and 65% of page width. Requires multiple distinct Y rows on BOTH
 * sides and a clean horizontal gutter with zero crossing tokens.
 */
function detectTwoColumnSplit(tokens: PositionedToken[], pageWidth: number): number | null {
  if (tokens.length < 6 || pageWidth <= 0) return null;

  const minGutterWidth = Math.max(16, pageWidth * 0.035);
  const startX = Math.floor(pageWidth * 0.28);
  const endX = Math.floor(pageWidth * 0.65);

  let bestSplit: number | null = null;
  let bestScore = 0;

  for (let splitX = startX; splitX <= endX; splitX += 6) {
    const halfGutter = minGutterWidth / 2;
    const leftTokens = tokens.filter(t => t.right <= splitX - halfGutter);
    const rightTokens = tokens.filter(t => t.x >= splitX + halfGutter);
    const crossing = tokens.filter(
      t => !(t.right <= splitX - halfGutter) && !(t.x >= splitX + halfGutter)
    );

    if (crossing.length > 0) continue;
    if (leftTokens.length < 3 || rightTokens.length < 3) continue;

    // Require distinct Y rows on BOTH left and right sides to avoid false positives
    const leftRows = new Set(leftTokens.map(t => Math.round(t.y / 6))).size;
    const rightRows = new Set(rightTokens.map(t => Math.round(t.y / 6))).size;
    if (leftRows < 3 || rightRows < 3) continue;

    // Require vertical overlap between the two columns (real side-by-side columns)
    const leftMinY = Math.min(...leftTokens.map(t => t.y));
    const leftMaxY = Math.max(...leftTokens.map(t => t.y));
    const rightMinY = Math.min(...rightTokens.map(t => t.y));
    const rightMaxY = Math.max(...rightTokens.map(t => t.y));
    const overlap = Math.min(leftMaxY, rightMaxY) - Math.max(leftMinY, rightMinY);
    if (overlap < 24) continue;

    // Prefer balanced columns with higher row counts
    const score = Math.min(leftRows, rightRows) * 10 + Math.min(leftTokens.length, rightTokens.length);
    if (score > bestScore) {
      bestScore = score;
      bestSplit = splitX;
    }
  }

  return bestSplit;
}

export function extractGeometricPageText(
  items: PdfTextItemLike[],
  pageNumber: number,
  pageWidth = 612
): GeometricPageResult {
  const tokens: PositionedToken[] = [];
  for (const item of items) {
    const str = (item.str ?? '').replace(/\s+/g, ' ').trim();
    if (!str) continue;
    const tx = item.transform;
    const x = typeof tx?.[4] === 'number' ? tx[4] : 0;
    const y = typeof tx?.[5] === 'number' ? tx[5] : 0;
    const width = typeof item.width === 'number' && item.width > 0 ? item.width : str.length * 4.5;
    tokens.push({ str, x, y, right: x + width });
  }

  if (tokens.length === 0) {
    return {
      pageNumber,
      text: '',
      lines: [],
      headings: [],
      multiColumnDetected: false,
    };
  }

  const splitX = detectTwoColumnSplit(tokens, pageWidth);
  const rawLines =
    splitX !== null
      ? [
          ...groupTokensIntoLines(
            tokens.filter(t => t.right <= splitX),
            pageNumber,
            'left'
          ),
          ...groupTokensIntoLines(
            tokens.filter(t => t.x >= splitX),
            pageNumber,
            'right'
          ),
        ]
      : groupTokensIntoLines(tokens, pageNumber, 'single');

  const headings: string[] = [];
  let currentSection: string | undefined;
  const lines: ExtractedLine[] = rawLines.map((rl, idx) => {
    if (isSectionHeading(rl.text)) {
      currentSection = rl.text.replace(/[:\-–—]+$/, '').trim();
      headings.push(currentSection);
    }
    return {
      pageNumber,
      lineNumber: idx + 1,
      text: rl.text,
      column: rl.column,
      section: currentSection,
    };
  });

  return {
    pageNumber,
    text: lines.map(l => l.text).join('\n'),
    lines,
    headings,
    multiColumnDetected: splitX !== null,
    warning:
      splitX !== null
        ? `Page ${pageNumber}: Detected a two-column layout. Left and right columns were extracted separately to avoid scrambling sentences — please review order carefully.`
        : undefined,
  };
}
