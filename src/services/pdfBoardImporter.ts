import * as pdfjsLib from 'pdfjs-dist/legacy/build/pdf.mjs';
import pdfWorkerUrl from 'pdfjs-dist/legacy/build/pdf.worker.min.mjs?url';
import type { AuthUser, Category, Clue, JeopardyBoard } from '../types/game';

// Configure pdf.js legacy worker cleanly for Vite + GitHub Pages + all mobile browsers
pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

export interface PdfTextToken {
  str: string;
  x: number;
  y: number; // Continuous vertical coordinate stitched across all pages
  localY: number;
  width: number;
  height: number;
  page: number;
  fontName: string;
  isBold: boolean;
}

export interface PdfLine {
  text: string;
  x: number;
  y: number;
  page: number;
  height: number;
  isBold: boolean;
  hasMixedBold: boolean;
  tokens: PdfTextToken[];
}

export interface PdfDivider {
  xMin: number;
  xMax: number;
  y: number; // Continuous stitched vertical coordinate matching PdfTextToken.y
  localY: number;
  page: number;
  isDotted: boolean;
}

export interface PdfImportResult {
  board: JeopardyBoard;
  stats: {
    categoriesCount: number;
    cluesCount: number;
    answersCount: number;
    strategy: 'grid' | 'list' | 'text';
  };
}

const VALUE_REGEX = /^\$?\s*(100|200|300|400|500|600|800|1000|1200|1600|2000)\s*[:.-]?$/;
const LINE_VALUE_PREFIX_REGEX =
  /^\$?\s*(100|200|300|400|500|600|800|1000|1200|1600|2000)(?:\s*(?:pts?|points?)?\s*[:.\-–—]\s*|\s+)(.*)$/i;

// Matches JeopardyLabs dot-divider lines ("........", "• • • •", "--------", "……")
const DOT_DIVIDER_LINE_REGEX = /^[.\u2024\u2026·•\-_—–=\s]+$/;
const INLINE_DOT_DIVIDER_REGEX = /^(.*?)\s*(?:[.\u2024\u2026·•]\s*){4,}(.*)$/;

function isDotDividerLine(text: string): boolean {
  const t = text.trim();
  if (!t) return false;
  if (!DOT_DIVIDER_LINE_REGEX.test(t)) return false;
  const nonSpace = t.replace(/\s+/g, '');
  // At least 3 divider characters (dots, bullets, dashes, ellipses)
  return nonSpace.length >= 3 || /[\u2026]{2,}/.test(nonSpace);
}

function isPrintChromeNoise(text: string): boolean {
  const t = text.trim();
  if (!t) return true;
  if (/^https?:\/\/(www\.)?jeopardylabs\.com/i.test(t)) return true;
  if (/^jeopardylabs\.com/i.test(t)) return true;
  if (/^\d+\s*\/\s*\d+$/.test(t)) return true; // page numbers like "1/2"
  if (/^page\s+\d+(\s+of\s+\d+)?$/i.test(t)) return true;
  if (/^\d{1,2}\/\d{1,2}\/\d{2,4},?\s+\d{1,2}:\d{2}\s*(AM|PM)?$/i.test(t)) return true;
  if (/^(print|answer key|jeopardylabs|download pdf)$/i.test(t)) return true;
  if (/\bjeopardy\s*labs\b$/i.test(t) && t.includes('-')) return true;
  return false;
}

function cleanTitleFromFilename(filename?: string): string {
  if (!filename) return 'Imported Jeopardy Board';
  return (
    filename
      .replace(/\.pdf$/i, '')
      .replace(/[_-]+/g, ' ')
      .replace(/\bjeopardylabs\b/gi, '')
      .replace(/\s+/g, ' ')
      .trim() || 'Imported Jeopardy Board'
  );
}

function detectBoldFont(fontName: string, fontFamily = ''): boolean {
  const combined = `${fontName} ${fontFamily}`.toLowerCase();
  return /bold|black|heavy|semibold|demi|medi/.test(combined);
}

function multiplyMatrix(m1: number[], m2: number[]): number[] {
  return [
    m1[0] * m2[0] + m1[2] * m2[1],
    m1[1] * m2[0] + m1[3] * m2[1],
    m1[0] * m2[2] + m1[2] * m2[3],
    m1[1] * m2[2] + m1[3] * m2[3],
    m1[0] * m2[4] + m1[2] * m2[5] + m1[4],
    m1[1] * m2[4] + m1[3] * m2[5] + m1[5],
  ];
}

function transformPoint(m: number[], x: number, y: number): [number, number] {
  return [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
}

interface RawPageDivider {
  xMin: number;
  xMax: number;
  localY: number;
  page: number;
  isDotted: boolean;
}

/**
 * Extracts horizontal dotted/dashed vector dividers (and single-cell thin rules)
 * from PDF vector drawing operations (e.g. CSS `border-bottom: dotted` or `<hr>`
 * printed by Chrome/Safari/Firefox from JeopardyLabs).
 */
async function extractPageHorizontalDividers(
  page: pdfjsLib.PDFPageProxy,
  viewportHeight: number,
  pageNum: number
): Promise<RawPageDivider[]> {
  try {
    const opList = await page.getOperatorList();
    const OPS = pdfjsLib.OPS;
    const fnArray = opList.fnArray;
    const argsArray = opList.argsArray;

    let ctm = [1, 0, 0, 1, 0, 0];
    let isDashed = false;
    const stack: Array<{ ctm: number[]; isDashed: boolean }> = [];

    const dividers: RawPageDivider[] = [];
    const tinyDots: Array<{ xMin: number; xMax: number; localY: number }> = [];

    for (let i = 0; i < fnArray.length; i++) {
      const fn = fnArray[i];
      const args = argsArray[i];

      if (fn === OPS.save) {
        stack.push({ ctm: [...ctm], isDashed });
      } else if (fn === OPS.restore) {
        const prev = stack.pop();
        if (prev) {
          ctm = prev.ctm;
          isDashed = prev.isDashed;
        }
      } else if (fn === OPS.transform && Array.isArray(args) && args.length >= 6) {
        ctm = multiplyMatrix(ctm, args as number[]);
      } else if (fn === OPS.setDash && Array.isArray(args)) {
        const dashArr = args[0];
        isDashed = Array.isArray(dashArr) && dashArr.length > 0;
      } else if (fn === OPS.constructPath && Array.isArray(args) && args.length >= 3) {
        const bbox = args[2];
        if (!bbox || bbox.length < 4) continue;
        const [bx0, by0, bx1, by1] = bbox as number[];
        if (!Number.isFinite(bx0) || !Number.isFinite(by0) || !Number.isFinite(bx1) || !Number.isFinite(by1)) {
          continue;
        }

        const corners = [
          transformPoint(ctm, bx0, by0),
          transformPoint(ctm, bx1, by0),
          transformPoint(ctm, bx0, by1),
          transformPoint(ctm, bx1, by1),
        ];
        const xs = corners.map((p) => p[0]);
        const localYs = corners.map((p) => viewportHeight - p[1]);
        const xMin = Math.min(...xs);
        const xMax = Math.max(...xs);
        const yMin = Math.min(...localYs);
        const yMax = Math.max(...localYs);
        const w = xMax - xMin;
        const h = yMax - yMin;
        const localY = (yMin + yMax) / 2;

        // Ignore page-edge artifacts outside printable area
        if (localY < 8 || localY > viewportHeight - 8) continue;

        if (h <= 4.5 && w >= 16) {
          // Check if the path is explicitly dashed OR built from multiple small dot subpaths
          const pathBuf = Array.isArray(args[1]) && args[1][0] ? args[1][0] : null;
          const hasManySubpaths = Boolean(pathBuf && typeof pathBuf.length === 'number' && pathBuf.length >= 24);
          dividers.push({
            xMin,
            xMax,
            localY,
            page: pageNum,
            isDotted: isDashed || hasManySubpaths,
          });
        } else if (w <= 6 && h <= 6 && (w >= 0.2 || h >= 0.2)) {
          tinyDots.push({ xMin, xMax, localY });
        }
      }
    }

    // Cluster individual tiny dots (e.g. Skia circle/square dots for CSS border-bottom: dotted)
    if (tinyDots.length >= 4) {
      tinyDots.sort((a, b) => a.localY - b.localY || a.xMin - b.xMin);
      const yRows: Array<typeof tinyDots> = [];
      for (const dot of tinyDots) {
        const lastRow = yRows[yRows.length - 1];
        if (lastRow && Math.abs(dot.localY - lastRow[0].localY) <= 2.5) {
          lastRow.push(dot);
        } else {
          yRows.push([dot]);
        }
      }
      for (const row of yRows) {
        if (row.length < 4) continue;
        row.sort((a, b) => a.xMin - b.xMin);
        let runStart = 0;
        for (let idx = 1; idx <= row.length; idx++) {
          const isBreak = idx === row.length || row[idx].xMin - row[idx - 1].xMax > 18;
          if (isBreak) {
            const runLen = idx - runStart;
            const runMinX = row[runStart].xMin;
            const runMaxX = row[idx - 1].xMax;
            if (runLen >= 4 && runMaxX - runMinX >= 16) {
              const avgY =
                row.slice(runStart, idx).reduce((s, d) => s + d.localY, 0) / runLen;
              dividers.push({
                xMin: runMinX,
                xMax: runMaxX,
                localY: avgY,
                page: pageNum,
                isDotted: true,
              });
            }
            runStart = idx;
          }
        }
      }
    }

    return dividers;
  } catch {
    return [];
  }
}

function groupTokensIntoLines(tokens: PdfTextToken[]): PdfLine[] {
  if (tokens.length === 0) return [];
  const sorted = [...tokens].sort((a, b) => {
    if (a.page !== b.page) return a.page - b.page;
    if (Math.abs(a.y - b.y) > 4.5) return a.y - b.y;
    return a.x - b.x;
  });

  const lines: PdfLine[] = [];
  let current: PdfTextToken[] = [];

  const flush = () => {
    if (current.length === 0) return;
    current.sort((a, b) => a.x - b.x);
    let text = '';
    for (let i = 0; i < current.length; i++) {
      const tok = current[i];
      if (i > 0) {
        const prev = current[i - 1];
        const gap = tok.x - (prev.x + prev.width);
        if (gap > 1.5 && !text.endsWith(' ') && !tok.str.startsWith(' ')) {
          text += ' ';
        }
      }
      text += tok.str;
    }
    const clean = text.replace(/\s+/g, ' ').trim();
    if (clean && !isPrintChromeNoise(clean)) {
      const boldCount = current.filter((t) => t.isBold).length;
      lines.push({
        text: clean,
        x: current[0].x,
        y: current.reduce((s, t) => s + t.y, 0) / current.length,
        page: current[0].page,
        height: Math.max(...current.map((t) => t.height)),
        isBold: boldCount >= Math.ceil(current.length * 0.6),
        hasMixedBold: boldCount > 0 && boldCount < current.length,
        tokens: current,
      });
    }
    current = [];
  };

  for (const tok of sorted) {
    if (
      current.length === 0 ||
      (tok.page === current[0].page && Math.abs(tok.y - current[0].y) <= Math.max(4.5, tok.height * 0.55))
    ) {
      current.push(tok);
    } else {
      flush();
      current.push(tok);
    }
  }
  flush();
  return lines;
}

function stripTrailingDots(text: string): string {
  return text
    .replace(/^(?:[.\u2024\u2026·•]\s*){3,}/g, '')
    .replace(/(?:\s*[.\u2024\u2026·•]){3,}$/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function splitByVectorDivider(
  lines: PdfLine[],
  dividers: PdfDivider[]
): { clue: string; answer: string } | null {
  if (lines.length < 2 || dividers.length === 0) return null;

  // Prefer dotted/dashed dividers over solid rules
  const ordered = [...dividers].sort((a, b) => {
    if (a.isDotted !== b.isDotted) return a.isDotted ? -1 : 1;
    return a.y - b.y;
  });

  for (const div of ordered) {
    const above: PdfLine[] = [];
    const below: PdfLine[] = [];
    for (const line of lines) {
      // Text baseline is at line.y; visual center is slightly above baseline.
      // A divider directly beneath a line sits at >= line.y - height*0.2.
      if (line.y - line.height * 0.2 <= div.y) {
        above.push(line);
      } else {
        below.push(line);
      }
    }
    if (above.length > 0 && below.length > 0) {
      return {
        clue: stripTrailingDots(above.map((l) => l.text).join(' ')),
        answer: stripTrailingDots(below.map((l) => l.text).join(' ')),
      };
    }
  }

  return null;
}

function splitCellClueAndAnswer(
  lines: PdfLine[],
  dividers: PdfDivider[] = []
): { clue: string; answer: string } {
  if (lines.length === 0) return { clue: '', answer: '' };

  // 0a. Priority #1: JeopardyLabs text dotted/dashed divider line ("..........." or "• • • •")
  const dividerIdx = lines.findIndex((l) => isDotDividerLine(l.text));
  if (dividerIdx >= 0) {
    const before = lines
      .slice(0, dividerIdx)
      .filter((l) => !isDotDividerLine(l.text))
      .map((l) => l.text)
      .join(' ')
      .trim();
    const after = lines
      .slice(dividerIdx + 1)
      .filter((l) => !isDotDividerLine(l.text))
      .map((l) => l.text)
      .join(' ')
      .trim();
    return {
      clue: stripTrailingDots(before),
      answer: stripTrailingDots(after),
    };
  }

  // 0b. Inline dotted divider inside a line (e.g. "Question text ......... Answer text")
  for (let i = 0; i < lines.length; i++) {
    const inlineMatch = lines[i].text.match(INLINE_DOT_DIVIDER_REGEX);
    if (inlineMatch) {
      const leftPart = [
        ...lines.slice(0, i).map((l) => l.text),
        inlineMatch[1].trim(),
      ]
        .filter(Boolean)
        .join(' ');
      const rightPart = [
        inlineMatch[2].trim(),
        ...lines.slice(i + 1).map((l) => l.text),
      ]
        .filter(Boolean)
        .join(' ');
      if (leftPart || rightPart) {
        return {
          clue: stripTrailingDots(leftPart),
          answer: stripTrailingDots(rightPart),
        };
      }
    }
  }

  // 0c. Vector dotted/dashed (or single-cell thin horizontal) divider extracted from PDF graphics
  const vectorSplit = splitByVectorDivider(lines, dividers);
  if (vectorSplit) {
    return vectorSplit;
  }

  const joined = lines.map((l) => l.text).join('\n').trim();

  // 1. Explicit markers: Answer: / A: / Response:
  const explicitMatch = joined.match(
    /^(?:Q(?:uestion)?|Clue)?\s*[:.-]?\s*([\s\S]+?)\s*(?:\n|\s+)(?:A(?:nswer)?|Response)\s*[:.-]\s*([\s\S]+)$/i
  );
  if (explicitMatch) {
    return {
      clue: explicitMatch[1].replace(/\s+/g, ' ').trim(),
      answer: explicitMatch[2].replace(/\s+/g, ' ').trim(),
    };
  }

  // 2. Single line with inline "?" split
  if (lines.length === 1) {
    const single = lines[0].text;
    const qIdx = single.indexOf('?');
    if (qIdx > 6 && qIdx < single.length - 2) {
      return {
        clue: single.slice(0, qIdx + 1).trim(),
        answer: single.slice(qIdx + 1).trim(),
      };
    }
    return { clue: single, answer: '' };
  }

  // 3. Font weight transition (regular clue lines -> bold answer lines or vice versa)
  const firstBold = lines[0].isBold;
  const transitionIdx = lines.findIndex((l, idx) => idx > 0 && l.isBold !== firstBold);
  if (transitionIdx > 0) {
    return {
      clue: lines
        .slice(0, transitionIdx)
        .map((l) => l.text)
        .join(' ')
        .trim(),
      answer: lines
        .slice(transitionIdx)
        .map((l) => l.text)
        .join(' ')
        .trim(),
    };
  }

  // 4. Largest same-page vertical Y-gap between paragraphs inside the cell
  let maxSamePageGap = 0;
  let maxSamePageGapIdx = -1;
  let maxCrossPageGap = 0;
  let maxCrossPageGapIdx = -1;
  const medianLineHeight = Math.max(8, lines[0].height || 10);
  for (let i = 1; i < lines.length; i++) {
    const gap = lines[i].y - lines[i - 1].y;
    if (lines[i].page === lines[i - 1].page) {
      if (gap > maxSamePageGap) {
        maxSamePageGap = gap;
        maxSamePageGapIdx = i;
      }
    } else if (gap > maxCrossPageGap) {
      maxCrossPageGap = gap;
      maxCrossPageGapIdx = i;
    }
  }
  if (maxSamePageGapIdx > 0 && maxSamePageGap > medianLineHeight * 1.55) {
    return {
      clue: lines
        .slice(0, maxSamePageGapIdx)
        .map((l) => l.text)
        .join(' ')
        .trim(),
      answer: lines
        .slice(maxSamePageGapIdx)
        .map((l) => l.text)
        .join(' ')
        .trim(),
    };
  }

  // 5. Question mark sentence boundary (checked BEFORE cross-page gap so a clue wrapping across a page break stays intact!)
  for (let i = 0; i < lines.length - 1; i++) {
    if (lines[i].text.trim().endsWith('?')) {
      return {
        clue: lines
          .slice(0, i + 1)
          .map((l) => l.text)
          .join(' ')
          .trim(),
        answer: lines
          .slice(i + 1)
          .map((l) => l.text)
          .join(' ')
          .trim(),
      };
    }
  }

  // 5b. Cross-page Y-gap fallback if no same-page gap or "?" boundary was found
  if (maxCrossPageGapIdx > 0 && maxCrossPageGap > medianLineHeight * 1.55) {
    return {
      clue: lines
        .slice(0, maxCrossPageGapIdx)
        .map((l) => l.text)
        .join(' ')
        .trim(),
      answer: lines
        .slice(maxCrossPageGapIdx)
        .map((l) => l.text)
        .join(' ')
        .trim(),
    };
  }

  // 6. Fallback: all lines except last as clue, last line as answer
  return {
    clue: lines
      .slice(0, -1)
      .map((l) => l.text)
      .join(' ')
      .trim(),
    answer: lines[lines.length - 1].text.trim(),
  };
}

function clusterValues(nums: number[], tolerance: number): number[] {
  if (nums.length === 0) return [];
  const sorted = [...nums].sort((a, b) => a - b);
  const clusters: number[][] = [[sorted[0]]];
  for (let i = 1; i < sorted.length; i++) {
    const last = clusters[clusters.length - 1];
    const avg = last.reduce((s, v) => s + v, 0) / last.length;
    if (Math.abs(sorted[i] - avg) <= tolerance) {
      last.push(sorted[i]);
    } else {
      clusters.push([sorted[i]]);
    }
  }
  return clusters.map((c) => c.reduce((s, v) => s + v, 0) / c.length);
}

function median(nums: number[]): number {
  if (nums.length === 0) return 0;
  const sorted = [...nums].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

/**
 * Strategy 1: Multi-Page Continuous 2D Grid / Table PDF Parser (JeopardyLabs Print Grid)
 * - Stitches all pages vertically into a continuous coordinate space
 * - Tracks per-column point-value row anchors (100–500 / 200–1000) so rows split across pages stay intact
 * - Uses both text dotted lines AND vector dotted dividers to cleanly split clues from answers
 */
function tryParseGridLayout(
  allTokens: PdfTextToken[],
  allDividers: PdfDivider[],
  fallbackTitle: string,
  user?: AuthUser | null
): JeopardyBoard | null {
  const cleanTokens = allTokens.filter((t) => !isPrintChromeNoise(t.str));

  // Find all point-value tokens across ALL stitched pages
  const rawValueTokens = cleanTokens.filter((t) => VALUE_REGEX.test(t.str.trim()));
  if (rawValueTokens.length < 6) return null;

  // Cluster column X centers across ALL pages (columns keep the exact same X positions on page 2+)
  const colCenters = clusterValues(
    rawValueTokens.map((t) => t.x + t.width / 2),
    48
  );
  if (colCenters.length < 3 || colCenters.length > 7) return null;

  // Build X column boundaries
  const colBounds: Array<{ left: number; right: number; center: number }> = colCenters.map(
    (center, i) => {
      const left = i === 0 ? -Infinity : (colCenters[i - 1] + center) / 2;
      const right = i === colCenters.length - 1 ? Infinity : (center + colCenters[i + 1]) / 2;
      return { left, right, center };
    }
  );
  const avgColWidth =
    colCenters.length >= 2
      ? (colCenters[colCenters.length - 1] - colCenters[0]) / (colCenters.length - 1)
      : 120;

  const getColIdx = (tok: PdfTextToken): number => {
    const cx = tok.x + tok.width / 2;
    return colBounds.findIndex((b) => cx >= b.left && cx < b.right);
  };

  // Prefer standalone point-value header tokens (not numbers like "100" embedded inside a clue sentence)
  const standaloneValueTokens = rawValueTokens.filter((tok) => {
    const colIdx = getColIdx(tok);
    if (colIdx < 0) return false;
    const b = colBounds[colIdx];
    const sameLineInCol = cleanTokens.filter(
      (other) =>
        other.page === tok.page &&
        Math.abs(other.y - tok.y) <= Math.max(4.5, tok.height * 0.55) &&
        other.x + other.width / 2 >= b.left &&
        other.x + other.width / 2 < b.right
    );
    const lineText = sameLineInCol
      .sort((a, bTok) => a.x - bTok.x)
      .map((t) => t.str.trim())
      .join('')
      .trim();
    return VALUE_REGEX.test(lineText);
  });

  const valueTokens = standaloneValueTokens.length >= 6 ? standaloneValueTokens : rawValueTokens;

  // Determine per-column row anchor Y positions.
  // First try canonical ascending point values (e.g. 100, 200, 300, 400, 500) so even if a page break
  // puts some columns' 500 header on Page 1 and others on Page 2, every column stays perfectly aligned!
  const valueToCols = new Map<number, Map<number, PdfTextToken[]>>();
  for (const tok of valueTokens) {
    const m = tok.str.trim().match(VALUE_REGEX);
    const colIdx = getColIdx(tok);
    if (!m || colIdx < 0) continue;
    const val = Number(m[1]);
    if (!valueToCols.has(val)) valueToCols.set(val, new Map());
    const colMap = valueToCols.get(val)!;
    if (!colMap.has(colIdx)) colMap.set(colIdx, []);
    colMap.get(colIdx)!.push(tok);
  }

  const minColsForRow = Math.max(2, Math.floor(colCenters.length * 0.5));
  const canonicalValues = Array.from(valueToCols.entries())
    .filter(([, colMap]) => colMap.size >= minColsForRow)
    .map(([val]) => val)
    .sort((a, b) => a - b)
    .slice(0, 6);

  let perColRowYs: number[][] = [];
  let rowCanonicalValues: number[] = [];

  if (canonicalValues.length >= 2) {
    rowCanonicalValues = canonicalValues;
    // Compute global median Y for each canonical value (using earliest occurrence in each column)
    const canonicalMedianYs = canonicalValues.map((val) => {
      const colMap = valueToCols.get(val)!;
      const ys = Array.from(colMap.values()).map((toks) => Math.min(...toks.map((t) => t.y)));
      return median(ys);
    });

    perColRowYs = colBounds.map((_, colIdx) => {
      const ys: number[] = [];
      let prevY = -Infinity;
      for (let r = 0; r < canonicalValues.length; r++) {
        const val = canonicalValues[r];
        const colToks = (valueToCols.get(val)?.get(colIdx) || []).filter((t) => t.y > prevY + 4);
        let chosenY: number;
        if (colToks.length > 0) {
          colToks.sort(
            (a, b) => Math.abs(a.y - canonicalMedianYs[r]) - Math.abs(b.y - canonicalMedianYs[r])
          );
          chosenY = colToks[0].y;
        } else {
          chosenY = Math.max(prevY + 12, canonicalMedianYs[r]);
        }
        ys.push(chosenY);
        prevY = chosenY;
      }
      return ys;
    });
  } else {
    // Fallback: Y-cluster rows across the stitched vertical axis
    const sortedValByY = [...valueTokens].sort((a, b) => a.y - b.y);
    const yGroups: PdfTextToken[][] = [];
    for (const tok of sortedValByY) {
      const lastGroup = yGroups[yGroups.length - 1];
      if (lastGroup && Math.abs(tok.y - lastGroup[0].y) <= 28) {
        lastGroup.push(tok);
      } else {
        yGroups.push([tok]);
      }
    }

    const rowGroups = yGroups.filter((g) => {
      const distinctCols = clusterValues(
        g.map((t) => t.x + t.width / 2),
        48
      );
      return distinctCols.length >= minColsForRow;
    });

    if (rowGroups.length < 2 || rowGroups.length > 6) return null;

    const sharedRowYs = rowGroups.map((g) => g.reduce((s, t) => s + t.y, 0) / g.length);
    perColRowYs = colBounds.map(() => [...sharedRowYs]);
    rowCanonicalValues = sharedRowYs.map((_, idx) => (idx + 1) * 200);
  }

  const numRows = Math.min(5, rowCanonicalValues.length);
  if (numRows < 2) return null;

  const firstRowY = Math.min(...perColRowYs.map((ys) => ys[0]));
  const aboveGridTokens = cleanTokens.filter((t) => t.page === 1 && t.y < firstRowY - 6);
  const aboveLines = groupTokensIntoLines(aboveGridTokens);

  let boardTitle = fallbackTitle;
  let catTopY = -Infinity;
  if (aboveLines.length > 0) {
    const topLine = aboveLines[0];
    const hasLowerCategoryLine = aboveLines.some((l) => l.y - topLine.y > 14);
    if (hasLowerCategoryLine) {
      boardTitle = topLine.text;
      catTopY = topLine.y + 8;
    }
  }

  // Extract category header titles from Page 1
  const catTitles: string[] = colBounds.slice(0, 6).map((bounds, colIdx) => {
    const headerTokens = aboveGridTokens.filter(
      (t) => t.y >= catTopY && t.x + t.width / 2 >= bounds.left && t.x + t.width / 2 < bounds.right
    );
    const headerLines = groupTokensIntoLines(headerTokens);
    return (
      headerLines
        .map((l) => l.text)
        .join(' ')
        .trim()
        .toUpperCase() || `CATEGORY ${colIdx + 1}`
    );
  });

  const catTitleNormalizedSet = new Set(
    catTitles.map((t) => t.toLowerCase().replace(/\s+/g, ' ').trim())
  );

  // Detect any repeated <thead> category headers at the top of page 2+ so they never pollute split 500 cells!
  const repeatedHeaderTokens = new Set<PdfTextToken>();
  const pageNumbers = Array.from(new Set(cleanTokens.map((t) => t.page))).filter((p) => p >= 2);
  for (const pg of pageNumbers) {
    const pgTokens = cleanTokens.filter((t) => t.page === pg);
    if (pgTokens.length === 0) continue;
    const minLocalY = Math.min(...pgTokens.map((t) => t.localY));
    const topBandTokens = pgTokens.filter((t) => t.localY <= minLocalY + 56);
    for (let cIdx = 0; cIdx < colBounds.length; cIdx++) {
      const bounds = colBounds[cIdx];
      const bandColTokens = topBandTokens.filter(
        (t) => t.x + t.width / 2 >= bounds.left && t.x + t.width / 2 < bounds.right
      );
      const bandLines = groupTokensIntoLines(bandColTokens);
      // Match the leading 1–3 lines at the top of this column against the known category headers
      for (let k = Math.min(3, bandLines.length); k >= 1; k--) {
        const prefixText = bandLines
          .slice(0, k)
          .map((l) => l.text)
          .join(' ')
          .toLowerCase()
          .replace(/\s+/g, ' ')
          .trim();
        if (prefixText && catTitleNormalizedSet.has(prefixText)) {
          for (let li = 0; li < k; li++) {
            bandLines[li].tokens.forEach((tok) => repeatedHeaderTokens.add(tok));
          }
          break;
        }
      }
    }
  }

  const boardId = `pdf-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
  const categories: Category[] = colBounds.slice(0, 6).map((bounds, colIdx) => {
    const colRowYs = perColRowYs[colIdx];
    const colLeft = Number.isFinite(bounds.left) ? bounds.left : bounds.center - avgColWidth / 2;
    const colRight = Number.isFinite(bounds.right) ? bounds.right : bounds.center + avgColWidth / 2;
    const colWidth = Math.max(40, colRight - colLeft);

    const clues: Clue[] = Array.from({ length: numRows }, (_, rowIdx) => {
      const rY = colRowYs[rowIdx];
      const nextY = rowIdx < numRows - 1 ? colRowYs[rowIdx + 1] - 6 : Infinity;
      const cellTokens = cleanTokens.filter((t) => {
        if (repeatedHeaderTokens.has(t)) return false;
        const cx = t.x + t.width / 2;
        return cx >= bounds.left && cx < bounds.right && t.y >= rY - 8 && t.y < nextY;
      });

      // Extract value and strip the leading point-value token (and optional adjacent "$")
      let value = rowCanonicalValues[rowIdx] || (rowIdx + 1) * 200;
      const contentTokens: PdfTextToken[] = [];
      let strippedValue = false;
      for (const tok of cellTokens) {
        const trimmed = tok.str.trim();
        const m = trimmed.match(VALUE_REGEX);
        if (!strippedValue && m && Math.abs(tok.y - rY) <= 16) {
          value = Number(m[1]) || value;
          strippedValue = true;
          continue;
        }
        if (trimmed === '$' && Math.abs(tok.y - rY) <= 16) {
          continue;
        }
        contentTokens.push(tok);
      }

      // Match vector dividers (especially dotted/dashed lines) inside this cell
      const cellDividers = allDividers.filter((div) => {
        if (div.y < rY - 4 || div.y >= nextY) return false;
        const overlapsX = div.xMax > colLeft + 4 && div.xMin < colRight - 4;
        if (!overlapsX) return false;
        const divWidth = div.xMax - div.xMin;
        // Dotted/dashed dividers always count; solid dividers only count if cell-width (not full-table border)
        return div.isDotted || divWidth <= colWidth * 1.15;
      });

      const cellLines = groupTokensIntoLines(contentTokens);
      const { clue, answer } = splitCellClueAndAnswer(cellLines, cellDividers);
      return {
        id: `${boardId}-${colIdx}-${rowIdx}`,
        value,
        clue,
        answer,
      };
    });

    return {
      id: `${boardId}-cat-${colIdx}`,
      title: catTitles[colIdx],
      clues,
    };
  });

  const creatorName = user?.displayName || (user?.email ? user.email.split('@')[0] : 'Creator');
  return {
    id: boardId,
    title: boardTitle,
    description: 'Imported from JeopardyLabs PDF',
    author: creatorName,
    ownerId: user?.uid,
    ownerName: creatorName,
    visibility: 'private',
    isBuiltIn: false,
    updatedAt: Date.now(),
    categories,
    finalJeopardy: {
      category: 'FINAL JEOPARDY',
      clue: '',
      answer: '',
    },
  };
}

/**
 * Strategy 2: Vertical Answer Key / List Parser (JeopardyLabs Answer Key PDF or pasted text)
 */
function parseVerticalLines(
  lines: PdfLine[],
  fallbackTitle: string,
  user?: AuthUser | null,
  allDividers: PdfDivider[] = []
): JeopardyBoard | null {
  if (lines.length === 0) return null;

  const boardId = `pdf-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
  let boardTitle = fallbackTitle;

  interface TempClue {
    value: number;
    lines: PdfLine[];
  }
  interface TempCat {
    title: string;
    clues: TempClue[];
  }

  const categories: TempCat[] = [];
  let currentCat: TempCat | null = null;
  let currentClue: TempClue | null = null;
  let pendingHeading: PdfLine | null = null;
  let inFinal = false;
  const finalLines: PdfLine[] = [];

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const txt = line.text.trim();
    if (!txt || isPrintChromeNoise(txt)) continue;

    if (/^final\s+jeopardy/i.test(txt)) {
      inFinal = true;
      currentClue = null;
      continue;
    }

    if (inFinal) {
      finalLines.push(line);
      continue;
    }

    const exactVal = txt.match(VALUE_REGEX);
    const prefixVal = !exactVal ? txt.match(LINE_VALUE_PREFIX_REGEX) : null;

    if (exactVal || prefixVal) {
      const val = Number(exactVal ? exactVal[1] : prefixVal![1]);
      const remainder = prefixVal ? prefixVal[2].trim() : '';

      const prevVal = currentCat?.clues[currentCat.clues.length - 1]?.value ?? -1;
      const shouldStartNewCat = !currentCat || val <= prevVal || Boolean(pendingHeading);

      if (shouldStartNewCat) {
        const title = pendingHeading?.text.toUpperCase() || `CATEGORY ${categories.length + 1}`;
        currentCat = { title, clues: [] };
        categories.push(currentCat);
        pendingHeading = null;
      }

      currentClue = { value: val, lines: [] };
      if (remainder) {
        currentClue.lines.push({ ...line, text: remainder });
      }
      currentCat!.clues.push(currentClue);
      continue;
    }

    const nextLine = lines[i + 1];
    const nextIsStartVal =
      nextLine &&
      (VALUE_REGEX.test(nextLine.text.trim()) || LINE_VALUE_PREFIX_REGEX.test(nextLine.text.trim()));

    if (nextIsStartVal && txt.length <= 65 && !isDotDividerLine(txt)) {
      const nextValMatch =
        nextLine.text.trim().match(VALUE_REGEX) || nextLine.text.trim().match(LINE_VALUE_PREFIX_REGEX);
      const nextVal = nextValMatch ? Number(nextValMatch[1]) : 9999;
      const prevVal = currentCat?.clues[currentCat.clues.length - 1]?.value ?? 9999;
      if (!currentCat || nextVal <= prevVal) {
        if (!currentCat && pendingHeading && boardTitle === fallbackTitle) {
          boardTitle = pendingHeading.text;
        }
        pendingHeading = line;
        currentClue = null;
        continue;
      }
    }

    if (!currentCat && !currentClue) {
      if (boardTitle === fallbackTitle && txt.length <= 80 && !isDotDividerLine(txt)) {
        boardTitle = txt;
      } else if (txt.length <= 65 && !isDotDividerLine(txt)) {
        pendingHeading = line;
      }
      continue;
    }

    if (currentClue) {
      currentClue.lines.push(line);
    }
  }

  if (categories.length === 0) return null;

  const builtCategories: Category[] = categories.slice(0, 6).map((cat, cIdx) => {
    const clues: Clue[] = cat.clues.slice(0, 5).map((cl, rIdx) => {
      const minY = cl.lines.length > 0 ? cl.lines[0].y : 0;
      const maxY = cl.lines.length > 0 ? cl.lines[cl.lines.length - 1].y : 0;
      const clueDividers = allDividers.filter((d) => d.isDotted && d.y >= minY - 4 && d.y <= maxY + 4);
      const { clue, answer } = splitCellClueAndAnswer(cl.lines, clueDividers);
      return {
        id: `${boardId}-${cIdx}-${rIdx}`,
        value: cl.value,
        clue,
        answer,
      };
    });

    const baseStep = clues[0]?.value || 200;
    while (clues.length < 5) {
      const rIdx = clues.length;
      clues.push({
        id: `${boardId}-${cIdx}-${rIdx}`,
        value: baseStep * (rIdx + 1),
        clue: '',
        answer: '',
      });
    }

    return {
      id: `${boardId}-cat-${cIdx}`,
      title: cat.title,
      clues,
    };
  });

  const finalParsed = splitCellClueAndAnswer(finalLines);
  const creatorName = user?.displayName || (user?.email ? user.email.split('@')[0] : 'Creator');

  return {
    id: boardId,
    title: boardTitle,
    description: 'Imported from JeopardyLabs PDF',
    author: creatorName,
    ownerId: user?.uid,
    ownerName: creatorName,
    visibility: 'private',
    isBuiltIn: false,
    updatedAt: Date.now(),
    categories: builtCategories,
    finalJeopardy: {
      category: 'FINAL JEOPARDY',
      clue: finalParsed.clue,
      answer: finalParsed.answer,
    },
  };
}

function scoreBoardQuality(board: JeopardyBoard | null): {
  score: number;
  cluesCount: number;
  answersCount: number;
} {
  if (!board) return { score: 0, cluesCount: 0, answersCount: 0 };
  let cluesCount = 0;
  let answersCount = 0;
  board.categories.forEach((cat) => {
    cat.clues.forEach((cl) => {
      if (cl.clue.trim()) cluesCount++;
      if (cl.answer.trim()) answersCount++;
    });
  });
  return {
    score: cluesCount * 2 + answersCount * 3 + board.categories.length * 2,
    cluesCount,
    answersCount,
  };
}

export function swapBoardCluesAndAnswers(board: JeopardyBoard): JeopardyBoard {
  const next = structuredClone(board);
  next.categories.forEach((cat) => {
    cat.clues.forEach((cl) => {
      const prevClue = cl.clue;
      cl.clue = cl.answer;
      cl.answer = prevClue;
    });
  });
  return next;
}

export function parseExtractedPdfData(
  allTokens: PdfTextToken[],
  allDividers: PdfDivider[],
  fallbackTitle: string,
  user?: AuthUser | null
): PdfImportResult {
  // Run both Multi-Page 2D Grid parser and Vertical Answer Key parser, pick whichever scores best
  const gridBoard = tryParseGridLayout(allTokens, allDividers, fallbackTitle, user);
  const allLines = groupTokensIntoLines(allTokens);
  const listBoard = parseVerticalLines(allLines, fallbackTitle, user, allDividers);

  const gridQuality = scoreBoardQuality(gridBoard);
  const listQuality = scoreBoardQuality(listBoard);

  if (gridQuality.score === 0 && listQuality.score === 0) {
    throw new Error(
      'Could not automatically detect Jeopardy categories and point values (100–500 or 200–1000) in this PDF. Try printing the JeopardyLabs "Answer Key" or "Grid" view as PDF, or use the Paste Text tab.'
    );
  }

  const useGrid = gridQuality.score >= listQuality.score && gridBoard !== null;
  const chosen = useGrid ? gridBoard! : listBoard!;
  const stats = useGrid ? gridQuality : listQuality;

  return {
    board: chosen,
    stats: {
      categoriesCount: chosen.categories.length,
      cluesCount: stats.cluesCount,
      answersCount: stats.answersCount,
      strategy: useGrid ? 'grid' : 'list',
    },
  };
}

export async function importBoardFromPdfBytes(
  data: Uint8Array,
  filename?: string,
  user?: AuthUser | null
): Promise<PdfImportResult> {
  const loadingTask = pdfjsLib.getDocument({ data });
  const pdf = await loadingTask.promise;

  interface ExtractedPage {
    pageNum: number;
    viewportHeight: number;
    rawTokens: Array<Omit<PdfTextToken, 'y'>>;
    rawDividers: RawPageDivider[];
  }

  const pages: ExtractedPage[] = [];
  for (let pageNum = 1; pageNum <= pdf.numPages; pageNum++) {
    const page = await pdf.getPage(pageNum);
    const viewport = page.getViewport({ scale: 1 });
    const textContent = await page.getTextContent();
    const styles = textContent.styles || {};

    const rawTokens: Array<Omit<PdfTextToken, 'y'>> = [];
    for (const item of textContent.items) {
      if (!('str' in item)) continue;
      const str = item.str;
      if (!str || !str.trim()) continue;
      const tx = item.transform;
      const fontName = item.fontName || '';
      const fontFamily = styles[fontName]?.fontFamily || '';
      const localY = viewport.height - tx[5];
      rawTokens.push({
        str,
        x: tx[4],
        localY,
        width: item.width || 0,
        height: Math.abs(tx[0]) || item.height || 10,
        page: pageNum,
        fontName,
        isBold: detectBoldFont(fontName, fontFamily),
      });
    }

    const rawDividers = await extractPageHorizontalDividers(page, viewport.height, pageNum);
    pages.push({ pageNum, viewportHeight: viewport.height, rawTokens, rawDividers });
  }

  // Detect repeated browser print header/footer strings appearing in top/bottom 30pt margins on multiple pages
  const repeatedMarginText = new Set<string>();
  if (pages.length >= 2) {
    const marginTextPages = new Map<string, Set<number>>();
    for (const pg of pages) {
      const marginTokens = pg.rawTokens.filter(
        (t) => t.localY <= 30 || t.localY >= pg.viewportHeight - 30
      );
      const marginLines = groupTokensIntoLines(
        marginTokens.map((t) => ({ ...t, y: t.localY }))
      );
      for (const ln of marginLines) {
        const key = ln.text.toLowerCase().replace(/\s+/g, ' ').trim();
        if (!key) continue;
        if (!marginTextPages.has(key)) marginTextPages.set(key, new Set());
        marginTextPages.get(key)!.add(pg.pageNum);
      }
    }
    for (const [key, pgSet] of marginTextPages.entries()) {
      if (pgSet.size >= 2) repeatedMarginText.add(key);
    }
  }

  const allTokens: PdfTextToken[] = [];
  const allDividers: PdfDivider[] = [];
  let cumulativeY = 0;

  for (const pg of pages) {
    let filteredTokens = pg.rawTokens;
    if (repeatedMarginText.size > 0) {
      const marginTokens = pg.rawTokens.filter(
        (t) => t.localY <= 30 || t.localY >= pg.viewportHeight - 30
      );
      const marginLines = groupTokensIntoLines(
        marginTokens.map((t) => ({ ...t, y: t.localY }))
      );
      const dropSet = new Set<Omit<PdfTextToken, 'y'>>();
      for (const ln of marginLines) {
        const key = ln.text.toLowerCase().replace(/\s+/g, ' ').trim();
        if (repeatedMarginText.has(key)) {
          for (const tok of ln.tokens) {
            const orig = marginTokens.find(
              (mt) => mt.x === tok.x && mt.localY === tok.localY && mt.str === tok.str
            );
            if (orig) dropSet.add(orig);
          }
        }
      }
      if (dropSet.size > 0) {
        filteredTokens = pg.rawTokens.filter((t) => !dropSet.has(t));
      }
    }

    // Filter out top/bottom browser print chrome when computing page content bounds
    const contentOnly = filteredTokens.filter((t) => !isPrintChromeNoise(t.str));
    const minY = contentOnly.length > 0 ? Math.min(...contentOnly.map((t) => t.localY)) : 0;
    const maxY =
      contentOnly.length > 0 ? Math.max(...contentOnly.map((t) => t.localY)) : pg.viewportHeight;
    const pageTopTrim = pg.pageNum === 1 ? 0 : Math.max(0, minY - 10);

    for (const tok of filteredTokens) {
      allTokens.push({
        ...tok,
        y: cumulativeY + (tok.localY - pageTopTrim),
      });
    }

    for (const div of pg.rawDividers) {
      allDividers.push({
        ...div,
        y: cumulativeY + (div.localY - pageTopTrim),
      });
    }

    // Advance continuous Y cursor smoothly so split rows across page breaks join cleanly
    cumulativeY += Math.max(40, maxY - pageTopTrim) + 12;
  }

  if (allTokens.length === 0) {
    throw new Error(
      'No selectable text found in this PDF. Make sure it was saved using Print → Save as PDF (not a scanned image).'
    );
  }

  const fallbackTitle = cleanTitleFromFilename(filename);
  return parseExtractedPdfData(allTokens, allDividers, fallbackTitle, user);
}

export async function importBoardFromPdfFile(
  file: File,
  user?: AuthUser | null
): Promise<PdfImportResult> {
  const buffer = await file.arrayBuffer();
  return importBoardFromPdfBytes(new Uint8Array(buffer), file.name, user);
}

export function importBoardFromPastedText(
  rawText: string,
  user?: AuthUser | null
): PdfImportResult {
  const rawLines = rawText.split(/\r?\n/);
  const pdfLines: PdfLine[] = [];
  let y = 0;
  for (const raw of rawLines) {
    const trimmed = raw.trim();
    if (!trimmed) {
      y += 22;
      continue;
    }
    pdfLines.push({
      text: trimmed,
      x: 0,
      y,
      page: 1,
      height: 11,
      isBold: false,
      hasMixedBold: false,
      tokens: [],
    });
    y += 12;
  }

  const board = parseVerticalLines(pdfLines, 'Imported Jeopardy Board', user);
  const quality = scoreBoardQuality(board);

  if (!board || quality.cluesCount === 0) {
    throw new Error(
      'Could not detect categories & point values (100–500 or 200–1000). Copy directly from a JeopardyLabs Print / Answer Key page.'
    );
  }

  return {
    board,
    stats: {
      categoriesCount: board.categories.length,
      cluesCount: quality.cluesCount,
      answersCount: quality.answersCount,
      strategy: 'text',
    },
  };
}
