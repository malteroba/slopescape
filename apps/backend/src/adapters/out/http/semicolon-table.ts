/** The rows of a semicolon-separated table by the names in its first line, as weather services publish them (no quotes). */
export function readTable(text: string): Record<string, string>[] {
    const [header = '', ...lines] = text.split(/\r?\n/);
    const names = header.split(';').map((name) => name.trim());
    return lines
        .filter((line) => line.trim() !== '')
        .map((line) => {
            const values = line.split(';');
            return Object.fromEntries(names.map((name, i) => [name, values[i]?.trim() ?? '']));
        });
}

/** `undefined` for an empty or unreadable cell. */
export function numberIn(cell: string | undefined): number | undefined {
    if (cell === undefined || cell === '') return undefined;
    const value = Number(cell);
    return Number.isFinite(value) ? value : undefined;
}
