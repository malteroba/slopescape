import type { SkiArea } from './ski-area';

const SPECIAL_LETTERS: Record<string, string> = { ß: 'ss', ø: 'o', æ: 'ae', œ: 'oe', ł: 'l', đ: 'd', ı: 'i' };

/** Lower case, without diacritics, punctuation and repeated whitespace (`Damüls-Mellau` → `damuls mellau`). */
export function normalizeSearchText(text: string): string {
    return text
        .toLowerCase()
        .normalize('NFD')
        .replace(/\p{M}/gu, '')
        .replace(/[ßøæœłđı]/g, (c) => SPECIAL_LETTERS[c] ?? c)
        .replace(/[^\p{L}\p{N}]+/gu, ' ')
        .trim();
}

/** A ski area with its precomputed search text. */
export interface SearchableSkiArea {
    readonly area: SkiArea;
    readonly text: string;
    readonly words: readonly string[];
}

export function toSearchable(area: SkiArea): SearchableSkiArea {
    const text = normalizeSearchText(area.name);
    return { area, text, words: text.split(' ') };
}

const Score = { None: 0, Fuzzy: 1, Substring: 2, WordPrefix: 3, Prefix: 4, Exact: 5 } as const;
type Score = (typeof Score)[keyof typeof Score];

/** Typos allowed for a query (part) of this length. */
const allowedTypos = (length: number): number => (length >= 8 ? 2 : length >= 4 ? 1 : 0);

/**
 * Ranks ski areas by name: exact > prefix > word prefix > substring > fuzzy (Damerau-Levenshtein);
 * ties: downhill before nordic-only, then more lifts, then name (FR-SEARCH-001/002).
 */
export function rankSkiAreas(query: string, areas: readonly SearchableSkiArea[], limit: number): SkiArea[] {
    const q = normalizeSearchText(query);
    if (q === '') return [];
    const tokens = q.split(' ');
    const fuzzy = q.length >= 4;
    return areas
        .map((entry) => ({ entry, score: score(q, tokens, fuzzy, entry) }))
        .filter(({ score }) => score > Score.None)
        .sort((a, b) => b.score - a.score || compareTieBreak(a.entry.area, b.entry.area))
        .slice(0, limit)
        .map(({ entry }) => entry.area);
}

function score(q: string, tokens: readonly string[], fuzzy: boolean, { text, words }: SearchableSkiArea): Score {
    if (text === q) return Score.Exact;
    if (text.startsWith(q)) return Score.Prefix;
    if (tokens.every((t) => words.some((w) => w.startsWith(t)))) return Score.WordPrefix;
    if (text.includes(q)) return Score.Substring;
    if (fuzzy && tokens.every((t) => words.some((w) => fuzzyWordMatch(t, w)))) return Score.Fuzzy;
    return Score.None;
}

function fuzzyWordMatch(token: string, word: string): boolean {
    const typos = allowedTypos(token.length);
    if (typos === 0) return word.startsWith(token);
    return damerauLevenshtein(token, word.slice(0, token.length), typos) <= typos || damerauLevenshtein(token, word, typos) <= typos;
}

const isNordicOnly = (area: SkiArea): boolean => !area.activities.includes('downhill');

function compareTieBreak(a: SkiArea, b: SkiArea): number {
    return Number(isNordicOnly(a)) - Number(isNordicOnly(b)) || b.liftCount - a.liftCount || a.name.localeCompare(b.name);
}

/** Optimal-string-alignment distance; returns `max + 1` as soon as the distance exceeds `max`. */
export function damerauLevenshtein(a: string, b: string, max = Infinity): number {
    if (Math.abs(a.length - b.length) > max) return max + 1;
    let previous2: number[] = [];
    let previous = Array.from({ length: b.length + 1 }, (_, j) => j);
    for (let i = 1; i <= a.length; i++) {
        const current = [i];
        let rowMin = i;
        for (let j = 1; j <= b.length; j++) {
            const cost = a[i - 1] === b[j - 1] ? 0 : 1;
            let value = Math.min(previous[j]! + 1, current[j - 1]! + 1, previous[j - 1]! + cost);
            if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
                value = Math.min(value, previous2[j - 2]! + 1);
            }
            current.push(value);
            rowMin = Math.min(rowMin, value);
        }
        if (rowMin > max) return max + 1;
        previous2 = previous;
        previous = current;
    }
    return previous[b.length]!;
}
