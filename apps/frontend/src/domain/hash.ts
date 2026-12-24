const FNV_OFFSET = 0x811c9dc5;

/** Deterministic pseudo-random number in [0, 1) for a string (FNV-1a with a final mix). */
export function hashString(value: string): number {
    return finishHash(continueHash(FNV_OFFSET, value));
}

/**
 * The FNV-1a state after `value`, to hash strings with a common prefix without building them:
 * `finishHash(continueHash(hashState(prefix), suffix)) === hashString(prefix + suffix)`.
 */
export function hashState(value: string): number {
    return continueHash(FNV_OFFSET, value);
}

export function continueHash(state: number, value: string): number {
    let h = state;
    for (let i = 0; i < value.length; i++) h = Math.imul(h ^ value.charCodeAt(i), 0x01000193);
    return h;
}

/** The number in [0, 1) for a hash state. */
export function finishHash(state: number): number {
    let h = Math.imul(state ^ (state >>> 15), 0x85ebca6b);
    h ^= h >>> 13;
    return (h >>> 0) / 4294967296;
}

/** Deterministic pseudo-random number in [0, 1) for integer inputs, e.g. grid indices. */
export function gridHash(a: number, b: number, c: number): number {
    let h = Math.imul(a, 0x27d4eb2d) ^ Math.imul(b, 0x165667b1) ^ Math.imul(c, 0x9e3779b1);
    h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
    h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
    h ^= h >>> 16;
    return (h >>> 0) / 4294967296;
}
