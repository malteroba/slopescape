/** `chosen` in the order of `all`, without duplicates and unknown values. */
export function inOrder<C extends string>(all: readonly C[], chosen: Iterable<C>): C[] {
    const set = new Set(chosen);
    return all.filter((category) => set.has(category));
}
