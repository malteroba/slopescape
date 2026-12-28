/** Names in capitals, as some networks write them, in normal spelling: `ST.ANTON/ARLBERG` → `St.Anton/Arlberg`. Others stay. */
export function stationName(name: string): string {
    if (name !== name.toLocaleUpperCase()) return name;
    return name
        .toLocaleLowerCase()
        .replace(/(^|[^\p{L}])(\p{L})/gu, (_match, before: string, letter: string) => before + letter.toLocaleUpperCase());
}
