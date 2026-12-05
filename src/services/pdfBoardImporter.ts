import * as pdfjsLib from 'pdfjs-dist/legacy/build/pdf.mjs';
import pdfWorkerUrl from 'pdfjs-dist/legacy/build/pdf.worker.min.mjs?url';
import type { AuthUser, Category, Clue, JeopardyBoard } from '../types/game';

// Configure pdf.js legacy worker cleanly for Vite + GitHub Pages + all mobile browsers
pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

export interface PdfTextToken {
  str: string;
  x: number;
  y: number;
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

function isPrintChromeNoise(text: string): boolean {
  const t = text.trim();
  if (!t) return true;
  if (/^https?:\/\/(www\.)?jeopardylabs\.com/i.test(t)) return true;
  if (/^jeopardylabs\.com/i.test(t)) return true;
  if (/^\d+\s*\/\s*\d+$/.test(t)) return true; // page numbers like "1/2"
  if (/^page\s+\d+(\s+of\s+\d+)?$/i.test(t)) return true;
  if (/^\d{1,2}\/\d{1,2}\/\d{2,4},?\s+\d{1,2}:\d{2}\s*(AM|PM)?$/i.test(t)) return true;
  if (/^(print|answer key|jeopardylabs|download pdf)$/i.test(t)) return true;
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

function splitCellClueAndAnswer(lines: PdfLine[]): { clue: string; answer: string } {
  if (lines.length === 0) return { clue: '', answer: '' };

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

  // 2. Single line with inline Q / A or "?" split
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

  // 3. Font weight transition (JeopardyLabs prints Answer in bold or distinct style below Question)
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

  // 4. Largest vertical Y-gap between paragraphs inside the cell
  let maxGap = 0;
  let maxGapIdx = -1;
  const medianLineHeight = Math.max(8, lines[0].height || 10);
  for (let i = 1; i < lines.length; i++) {
    if (lines[i].page !== lines[i - 1].page) continue;
    const gap = lines[i].y - lines[i - 1].y;
    if (gap > maxGap) {
      maxGap = gap;
      maxGapIdx = i;
    }
  }
  if (maxGapIdx > 0 && maxGap > medianLineHeight * 1.55) {
    return {
      clue: lines
        .slice(0, maxGapIdx)
        .map((l) => l.text)
        .join(' ')
        .trim(),
      answer: lines
        .slice(maxGapIdx)
        .map((l) => l.text)
        .join(' ')
        .trim(),
    };
  }

  // 5. Question mark sentence boundary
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

/**
 * Strategy 1: 2D Grid / Table PDF Parser (JeopardyLabs Print Grid view)
 */
function tryParseGridLayout(
  allTokens: PdfTextToken[],
  fallbackTitle: string,
  user?: AuthUser | null
): JeopardyBoard | null {
  // Focus on page 1 (or page with the most point-value markers)
  const pageCounts = new Map<number, number>();
  allTokens.forEach((t) => {
    if (VALUE_REGEX.test(t.str.trim())) {
      pageCounts.set(t.page, (pageCounts.get(t.page) || 0) + 1);
    }
  });

  let bestPage = 1;
  let bestCount = 0;
  pageCounts.forEach((cnt, pg) => {
    if (cnt > bestCount) {
      bestCount = cnt;
      bestPage = pg;
    }
  });

  if (bestCount < 6) return null; // Not enough value markers to be a 2D grid

  const pageTokens = allTokens.filter((t) => t.page === bestPage && !isPrintChromeNoise(t.str));
  const valueTokens = pageTokens.filter((t) => VALUE_REGEX.test(t.str.trim()));

  // Cluster column X centers (typical page width 612–792pt, 5–6 cols ~ 100–140pt wide)
  const colCenters = clusterValues(
    valueTokens.map((t) => t.x + t.width / 2),
    48
  );
  if (colCenters.length < 3 || colCenters.length > 7) return null;

  // Cluster row Y positions of value headers
  const rowYs = clusterValues(
    valueTokens.map((t) => t.y),
    26
  );
  if (rowYs.length < 2 || rowYs.length > 6) return null;

  // Build X column boundaries
  const colBounds: Array<{ left: number; right: number }> = colCenters.map((center, i) => {
    const left = i === 0 ? -Infinity : (colCenters[i - 1] + center) / 2;
    const right = i === colCenters.length - 1 ? Infinity : (center + colCenters[i + 1]) / 2;
    return { left, right };
  });

  const firstRowY = rowYs[0];
  const aboveGridTokens = pageTokens.filter((t) => t.y < firstRowY - 6);
  const aboveLines = groupTokensIntoLines(aboveGridTokens);

  // Extract board title (highest large text above category header band)
  let boardTitle = fallbackTitle;
  let catTopY = -Infinity;
  if (aboveLines.length > 0) {
    const topLine = aboveLines[0];
    // If the topmost line is noticeably higher or larger than category lines, treat as board title
    const hasLowerCategoryLine = aboveLines.some((l) => l.y - topLine.y > 14);
    if (hasLowerCategoryLine) {
      boardTitle = topLine.text;
      catTopY = topLine.y + 8;
    }
  }

  const boardId = `pdf-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
  const categories: Category[] = colBounds.slice(0, 6).map((bounds, colIdx) => {
    const headerTokens = aboveGridTokens.filter(
      (t) => t.y >= catTopY && t.x + t.width / 2 >= bounds.left && t.x + t.width / 2 < bounds.right
    );
    const headerLines = groupTokensIntoLines(headerTokens);
    const catTitle =
      headerLines
        .map((l) => l.text)
        .join(' ')
        .trim()
        .toUpperCase() || `CATEGORY ${colIdx + 1}`;

    const clues: Clue[] = rowYs.slice(0, 5).map((rY, rowIdx) => {
      const nextY = rowIdx < rowYs.length - 1 ? rowYs[rowIdx + 1] - 6 : Infinity;
      const cellTokens = pageTokens.filter((t) => {
        const cx = t.x + t.width / 2;
        return cx >= bounds.left && cx < bounds.right && t.y >= rY - 8 && t.y < nextY;
      });

      // Extract value and strip the value marker token itself
      let value = (rowIdx + 1) * 200;
      const contentTokens: PdfTextToken[] = [];
      let strippedValue = false;
      for (const tok of cellTokens) {
        const m = tok.str.trim().match(VALUE_REGEX);
        if (!strippedValue && m && Math.abs(tok.y - rY) <= 14) {
          value = Number(m[1]) || value;
          strippedValue = true;
          continue;
        }
        contentTokens.push(tok);
      }

      const cellLines = groupTokensIntoLines(contentTokens);
      const { clue, answer } = splitCellClueAndAnswer(cellLines);
      return {
        id: `${boardId}-${colIdx}-${rowIdx}`,
        value,
        clue,
        answer,
      };
    });

    return {
      id: `${boardId}-cat-${colIdx}`,
      title: catTitle,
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
  user?: AuthUser | null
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

    // Check if this line is a standalone value marker ("100", "$200") or prefixed ("$200: Clue...")
    const exactVal = txt.match(VALUE_REGEX);
    const prefixVal = !exactVal ? txt.match(LINE_VALUE_PREFIX_REGEX) : null;

    if (exactVal || prefixVal) {
      const val = Number(exactVal ? exactVal[1] : prefixVal![1]);
      const remainder = prefixVal ? prefixVal[2].trim() : '';

      // Start a new category if none yet, or value restarted (e.g. 500 -> 100), or pending heading exists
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

    // Look ahead: if the NEXT non-empty line is a low value marker (100/200/400), this line is a Category Heading!
    const nextLine = lines[i + 1];
    const nextIsStartVal =
      nextLine &&
      (VALUE_REGEX.test(nextLine.text.trim()) || LINE_VALUE_PREFIX_REGEX.test(nextLine.text.trim()));

    if (nextIsStartVal && txt.length <= 65) {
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

    // If before any category/clue started, treat first line as board title and second as pending heading
    if (!currentCat && !currentClue) {
      if (boardTitle === fallbackTitle && txt.length <= 80) {
        boardTitle = txt;
      } else if (txt.length <= 65) {
        pendingHeading = line;
      }
      continue;
    }

    // Otherwise append to the active clue block
    if (currentClue) {
      currentClue.lines.push(line);
    }
  }

  if (categories.length === 0) return null;

  const builtCategories: Category[] = categories.slice(0, 6).map((cat, cIdx) => {
    const clues: Clue[] = cat.clues.slice(0, 5).map((cl, rIdx) => {
      const { clue, answer } = splitCellClueAndAnswer(cl.lines);
      return {
        id: `${boardId}-${cIdx}-${rIdx}`,
        value: cl.value,
        clue,
        answer,
      };
    });

    // Pad up to 5 rows if fewer than 5 parsed so the editor grid stays balanced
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

export async function importBoardFromPdfFile(
  file: File,
  user?: AuthUser | null
): Promise<PdfImportResult> {
  const buffer = await file.arrayBuffer();
  const loadingTask = pdfjsLib.getDocument({ data: new Uint8Array(buffer) });
  const pdf = await loadingTask.promise;

  const allTokens: PdfTextToken[] = [];
  for (let pageNum = 1; pageNum <= pdf.numPages; pageNum++) {
    const page = await pdf.getPage(pageNum);
    const viewport = page.getViewport({ scale: 1 });
    const textContent = await page.getTextContent();
    const styles = textContent.styles || {};

    for (const item of textContent.items) {
      if (!('str' in item)) continue;
      const str = item.str;
      if (!str || !str.trim()) continue;
      const tx = item.transform;
      const fontName = item.fontName || '';
      const fontFamily = styles[fontName]?.fontFamily || '';
      allTokens.push({
        str,
        x: tx[4],
        y: viewport.height - tx[5],
        width: item.width || 0,
        height: Math.abs(tx[0]) || item.height || 10,
        page: pageNum,
        fontName,
        isBold: detectBoldFont(fontName, fontFamily),
      });
    }
  }

  if (allTokens.length === 0) {
    throw new Error(
      'No selectable text found in this PDF. Make sure it was saved using Print → Save as PDF (not a scanned image).'
    );
  }

  const fallbackTitle = cleanTitleFromFilename(file.name);

  // Run both 2D Grid parser and Vertical Answer Key parser, and pick whichever extracted a cleaner board
  const gridBoard = tryParseGridLayout(allTokens, fallbackTitle, user);
  const allLines = groupTokensIntoLines(allTokens);
  const listBoard = parseVerticalLines(allLines, fallbackTitle, user);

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
      y += 22; // preserve paragraph break spacing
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
