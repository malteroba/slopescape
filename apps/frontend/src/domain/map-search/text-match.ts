const SPECIAL_LETTERS: Readonly<Record<string, string>> = { ß: 'ss', ø: 'o', æ: 'ae', œ: 'oe', ł: 'l', đ: 'd', ı: 'i' };

/** Lower case, without diacritics, punctuation and repeated whitespace, like the ski-area search of the backend (`Damüls-Mellau` → `damuls mellau`). */
export function normalizeSearchText(text: string): string {
    return text
        .toLowerCase()
        .normalize('NFD')
        .replace(/\p{M}/gu, '')
        .replace(/[ßøæœłđı]/g, (letter) => SPECIAL_LETTERS[letter] ?? letter)
        .replace(/[^\p{L}\p{N}]+/gu, ' ')
        .trim();
}

/** A text prepared for matching. */
export interface SearchText {
    text: string;
    words: readonly string[];
}

export function searchText(value: string): SearchText {
    const text = normalizeSearchText(value);
    return { text, words: text.split(' ') };
}

const Score = { None: 0, Fuzzy: 1, Category: 2, Substring: 3, WordPrefix: 4, Prefix: 5, WholeWords: 6, Exact: 7 } as const;
type Score = (typeof Score)[keyof typeof Score];

/** Typos allowed in a word of this length. */
const allowedTypos = (length: number): number => (length >= 8 ? 2 : length >= 4 ? 1 : 0);

/**
 * How well a normalised query matches a name, 0 if not at all: whole words before prefixes, so `5` finds run 5 before
 * run 50; then parts of words, the category, and names with typos. One letter has to be a word of the name.
 */
export function matchText(query: string, name: SearchText, category: SearchText): Score {
    const tokens = query.split(' ');
    const all = (matches: (token: string, word: string) => boolean, words: readonly string[]): boolean =>
        tokens.every((token) => words.some((word) => matches(token, word)));
    const isPrefix = (token: string, word: string): boolean => word.startsWith(token);
    if (name.text === query) return Score.Exact;
    if (all((token, word) => word === token, name.words)) return Score.WholeWords;
    // a single letter would find too much, a digit is the beginning of a number: `5` finds 5a too
    if (query.length < 2) return /\d/.test(query) && all(isPrefix, name.words) ? Score.WordPrefix : Score.None;
    if (name.text.startsWith(query)) return Score.Prefix;
    if (all(isPrefix, name.words)) return Score.WordPrefix;
    if (name.text.includes(query)) return Score.Substring;
    // also mixed, e.g. `restaurant uga`
    if (all(isPrefix, [...name.words, ...category.words])) return Score.Category;
    return all(isTypo, name.words) ? Score.Fuzzy : Score.None;
}

/** The token is the word or its beginning, with a few typos. */
function isTypo(token: string, word: string): boolean {
    const typos = allowedTypos(token.length);
    if (typos === 0) return word.startsWith(token);
    return editDistance(token, word) <= typos || editDistance(token, word.slice(0, token.length)) <= typos;
}

/** Insertions, deletions, replacements and swaps of neighbouring letters between two words. */
function editDistance(a: string, b: string): number {
    let beforePrevious: number[] = [];
    let previous = Array.from({ length: b.length + 1 }, (_, j) => j);
    for (let i = 1; i <= a.length; i++) {
        const current = [i];
        for (let j = 1; j <= b.length; j++) {
            const replaced = previous[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1);
            const swapped = i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1] ? beforePrevious[j - 2]! + 1 : Infinity;
            current.push(Math.min(previous[j]! + 1, current[j - 1]! + 1, replaced, swapped));
        }
        beforePrevious = previous;
        previous = current;
    }
    return previous[b.length]!;
}
