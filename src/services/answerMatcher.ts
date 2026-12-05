// Smart Jeopardy response grader with question-prefix stripping, diacritic folding,
// comma-separated multi-answer count checking, alternate-answer parsing, and Levenshtein typo tolerance.

function normalizeText(raw: string): string {
  return raw
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '') // strip accents (Björk -> bjork, Mjölnir -> mjolnir)
    .replace(/['’`"“”.,!?;:()\-_/]/g, ' ')
    .replace(
      /^\s*(what|who|where|when|why|how)\s+(is|are|was|were|s)\s+/i,
      ''
    )
    .replace(/^\s*(whats|whos|wheres)\s+/i, '')
    .replace(/\b(the|a|an)\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function levenshtein(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  if (m === 0) return n;
  if (n === 0) return m;
  const dp: number[] = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= m; i++) {
    let prev = dp[0];
    dp[0] = i;
    for (let j = 1; j <= n; j++) {
      const temp = dp[j];
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      dp[j] = Math.min(dp[j] + 1, dp[j - 1] + 1, prev + cost);
      prev = temp;
    }
  }
  return dp[n];
}

/**
 * Splits a comma-separated official answer into distinct items.
 * Example: "What are Mercury, Venus, and Earth?" -> ["Mercury", "Venus", "Earth"]
 * Returns empty or 1-element array if the answer does not use commas to list multiple answers.
 */
export function splitMultiAnswers(officialAnswer: string): string[] {
  if (!officialAnswer || !officialAnswer.includes(',')) return [];
  const cleaned = officialAnswer
    .replace(/^\s*(what|who|where|when|why|how)\s+(is|are|was|were)\s+/i, '')
    .replace(/[?.!]+$/g, '')
    .trim();

  const rawParts = cleaned
    .split(/\s*,\s*(?:and\s+|or\s+|&\s*)?/i)
    .map((p) => p.replace(/^\s*(?:and|or|&)\s+/i, '').trim())
    .filter(Boolean);

  // Deduplicate normalized items while preserving original display text
  const seen = new Set<string>();
  const unique: string[] = [];
  for (const part of rawParts) {
    const norm = normalizeText(part);
    if (norm && !seen.has(norm)) {
      seen.add(norm);
      unique.push(part);
    }
  }
  return unique.length >= 2 ? unique : [];
}

function matchesSingleTarget(guessNorm: string, targetNorm: string): boolean {
  if (!guessNorm || !targetNorm) return false;
  if (guessNorm === targetNorm) return true;

  if (/^\d+$/.test(guessNorm) && targetNorm.startsWith(`${guessNorm} `)) {
    return true;
  }

  const dist = levenshtein(guessNorm, targetNorm);
  const maxDist =
    targetNorm.length <= 4 ? 0 : targetNorm.length <= 7 ? 1 : targetNorm.length <= 13 ? 2 : 3;
  if (dist <= maxDist) return true;

  if (targetNorm.length >= 5 && guessNorm.includes(targetNorm) && guessNorm.length <= targetNorm.length + 14) {
    return true;
  }

  return false;
}

function extractAcceptableTargets(officialAnswer: string): string[] {
  const targets = new Set<string>();
  const addIfValid = (str: string) => {
    const clean = normalizeText(str);
    if (clean.length > 0) targets.add(clean);
  };

  addIfValid(officialAnswer);

  const withoutParens = officialAnswer.replace(/\([^)]*\)/g, ' ');
  addIfValid(withoutParens);

  const parenMatches = officialAnswer.match(/\(([^)]+)\)/g) || [];
  parenMatches.forEach((seg) => {
    const inner = seg.slice(1, -1).replace(/^\s*or\s+/i, '');
    inner.split(/\s+or\s+|\/|,/i).forEach(addIfValid);
  });

  withoutParens.split(/\s+or\s+|\//i).forEach(addIfValid);

  if (/^\s*who\s+(is|was|are|were)\b/i.test(officialAnswer)) {
    const cleanMain = normalizeText(withoutParens);
    const words = cleanMain.split(' ').filter(Boolean);
    if (words.length >= 2 && words[words.length - 1].length >= 4) {
      targets.add(words[words.length - 1]);
    }
  }

  return Array.from(targets);
}

/**
 * Evaluates a player's typed answer against the official answer.
 * When the official answer has comma-separated items, checks how many distinct items the player matched
 * against `requiredAnswerCount` (defaults to 1 if comma-separated and unspecified).
 */
export function isAnswerCorrect(
  playerInput: string,
  officialAnswer: string,
  requiredAnswerCount?: number
): boolean {
  const guess = normalizeText(playerInput);
  if (!guess) return false;

  const multiItems = splitMultiAnswers(officialAnswer);
  if (multiItems.length >= 2) {
    const required = Math.min(
      multiItems.length,
      Math.max(1, Math.floor(requiredAnswerCount || 1))
    );

    // Split player's guess by commas, "and", "&", "/", or newlines
    const playerChunks = playerInput
      .split(/\s*(?:,|\/|&|\band\b|\n)\s*/i)
      .map((chunk) => normalizeText(chunk))
      .filter(Boolean);

    let matchedItems = 0;
    for (const item of multiItems) {
      const targetNorm = normalizeText(item);
      if (!targetNorm) continue;

      // Check direct chunk match first (handles typos per item cleanly)
      let hit = playerChunks.some((chunk) => matchesSingleTarget(chunk, targetNorm));

      // Also check substring / word-window match in the whole normalized guess
      // (so "Mercury Venus" without a comma still matches both Mercury and Venus!)
      if (!hit && targetNorm.length >= 3) {
        const wholeWords = guess.split(' ').filter(Boolean);
        const targetWordCount = targetNorm.split(' ').filter(Boolean).length;
        for (let i = 0; i <= wholeWords.length - targetWordCount; i++) {
          const windowStr = wholeWords.slice(i, i + targetWordCount).join(' ');
          if (matchesSingleTarget(windowStr, targetNorm)) {
            hit = true;
            break;
          }
        }
      }

      if (hit) matchedItems++;
    }

    if (matchedItems >= required) return true;
  }

  // Standard single-answer check (also covers full exact phrase matches)
  const targets = extractAcceptableTargets(officialAnswer);
  for (const target of targets) {
    if (matchesSingleTarget(guess, target)) return true;
  }

  return false;
}
