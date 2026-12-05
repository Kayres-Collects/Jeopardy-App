// Smart Jeopardy response grader with question-prefix stripping, diacritic folding,
// alternate-answer parsing, and Levenshtein typo tolerance.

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

function extractAcceptableTargets(officialAnswer: string): string[] {
  const targets = new Set<string>();
  const addIfValid = (str: string) => {
    const clean = normalizeText(str);
    if (clean.length > 0) targets.add(clean);
  };

  addIfValid(officialAnswer);

  // Strip parenthetical note for main form: "What is an apex (or climax)?" -> "apex"
  const withoutParens = officialAnswer.replace(/\([^)]*\)/g, ' ');
  addIfValid(withoutParens);

  // Extract inside parentheses: "(or climax)" -> "climax"
  const parenMatches = officialAnswer.match(/\(([^)]+)\)/g) || [];
  parenMatches.forEach((seg) => {
    const inner = seg.slice(1, -1).replace(/^\s*or\s+/i, '');
    inner.split(/\s+or\s+|\/|,/i).forEach(addIfValid);
  });

  // Split slash / "or" variants
  withoutParens.split(/\s+or\s+|\//i).forEach(addIfValid);

  // For "Who is First Last?" allow matching just the last name (Jeopardy standard rule)
  if (/^\s*who\s+(is|was|are|were)\b/i.test(officialAnswer)) {
    const cleanMain = normalizeText(withoutParens);
    const words = cleanMain.split(' ').filter(Boolean);
    if (words.length >= 2 && words[words.length - 1].length >= 4) {
      targets.add(words[words.length - 1]);
    }
  }

  return Array.from(targets);
}

export function isAnswerCorrect(playerInput: string, officialAnswer: string): boolean {
  const guess = normalizeText(playerInput);
  if (!guess) return false;

  const targets = extractAcceptableTargets(officialAnswer);
  if (targets.length === 0) return false;

  for (const target of targets) {
    if (guess === target) return true;

    // Numeric exact match (e.g. "8" matches "8 minutes")
    if (/^\d+$/.test(guess) && target.startsWith(`${guess} `)) {
      return true;
    }

    // Typo tolerance scaled by target length
    const dist = levenshtein(guess, target);
    const maxDist = target.length <= 4 ? 0 : target.length <= 7 ? 1 : target.length <= 13 ? 2 : 3;
    if (dist <= maxDist) return true;

    // Allow concise answer containing full target (e.g., "the movie jurassic park")
    if (target.length >= 5 && guess.includes(target) && guess.length <= target.length + 14) {
      return true;
    }
  }

  return false;
}
