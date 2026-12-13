/** Keeps the shown categories of a layer (e.g. run or label categories), so that a link or a reload shows the same. */
export interface CategoryStore<C extends string> {
    /** The kept categories, or `undefined` for the default. */
    load(): C[] | undefined;
    save(categories: readonly C[]): void;
}
