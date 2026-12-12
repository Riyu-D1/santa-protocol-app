export interface NormalizedText {
  readonly original: string;
  readonly text: string;
  readonly map: readonly {
    readonly start: number;
    readonly end: number;
  }[];
}

export interface TextRange {
  readonly start: number;
  readonly end: number;
}

const COMBINING_MARK = /\p{M}/u;
const LETTER_OR_NUMBER = /\p{L}|\p{N}/u;
const LETTER = /\p{L}/u;
const WHITESPACE = /\s/u;

export function isLetterOrNumber(character: string | undefined): boolean {
  return character !== undefined && LETTER_OR_NUMBER.test(character);
}

export function isLetter(character: string | undefined): boolean {
  return character !== undefined && LETTER.test(character);
}

function normalisedCharacter(character: string): string {
  if (isLetterOrNumber(character)) {
    return character;
  }
  if (character === '.' || character === '!' || character === '?' || character === '\n') {
    return character;
  }
  if (WHITESPACE.test(character)) {
    return ' ';
  }
  return ' ';
}

/**
 * Lower-case, remove diacritics and treat punctuation as separation while
 * keeping a UTF-16 index map back to the original string. Full stops,
 * question marks, exclamation marks and newlines are retained as sentence
 * boundaries.
 */
export function normaliseText(input: string): NormalizedText {
  let output = '';
  const map: { start: number; end: number }[] = [];

  for (let originalIndex = 0; originalIndex < input.length;) {
    const codePoint = input.codePointAt(originalIndex);
    if (codePoint === undefined) {
      break;
    }
    const character = String.fromCodePoint(codePoint);
    const sourceEnd = originalIndex + character.length;

    for (const decomposed of character.normalize('NFD')) {
      if (COMBINING_MARK.test(decomposed)) {
        continue;
      }
      for (const lowered of decomposed.toLowerCase()) {
        const normalised = normalisedCharacter(lowered);
        output += normalised;
        map.push({ start: originalIndex, end: sourceEnd });
      }
    }
    originalIndex = sourceEnd;
  }

  return { original: input, text: output, map };
}

export function normaliseTerm(input: string): string {
  return normaliseText(input)
    .text.replace(/[.!?\n]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function sentenceRanges(normalised: string): TextRange[] {
  const ranges: TextRange[] = [];
  let start = 0;

  const pushRange = (rawStart: number, rawEnd: number) => {
    let trimmedStart = rawStart;
    let trimmedEnd = rawEnd;
    while (trimmedStart < trimmedEnd && /\s/.test(normalised[trimmedStart])) {
      trimmedStart += 1;
    }
    while (trimmedEnd > trimmedStart && /[\s.!?]/.test(normalised[trimmedEnd - 1])) {
      trimmedEnd -= 1;
    }
    if (trimmedEnd > trimmedStart) {
      ranges.push({ start: trimmedStart, end: trimmedEnd });
    }
  };

  for (let index = 0; index < normalised.length; index += 1) {
    if (normalised[index] === '.' || normalised[index] === '!' || normalised[index] === '?' || normalised[index] === '\n') {
      pushRange(start, index + 1);
      start = index + 1;
    }
  }
  pushRange(start, normalised.length);
  return ranges;
}

export function originalSpan(normalised: NormalizedText, start: number, end: number): TextRange | null {
  if (start < 0 || end <= start || end > normalised.map.length) {
    return null;
  }
  const first = normalised.map[start];
  const last = normalised.map[end - 1];
  if (!first || !last) {
    return null;
  }
  return { start: first.start, end: last.end };
}

export function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
