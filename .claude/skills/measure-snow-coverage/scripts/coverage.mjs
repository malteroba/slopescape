// Share of the ski areas with a snow reliability and with a current snow depth, by country and length of the runs.
// Usage: node coverage.mjs <list.json> [<list-before.json>]   (answers of GET /api/v1/ski-areas/list)
import { readFileSync } from 'node:fs';

/** Ski areas with more than this are the ones that count (maintainer, 2026-12-29). */
const LONG_KM = 10;
/** Countries with fewer long ski areas are summed up as "Others". */
const MIN_LONG_AREAS = 5;

const runsKm = (area) => Object.values(area.statistics?.runLengthKm ?? {}).reduce((sum, km) => sum + km, 0);
const isLong = (area) => runsKm(area) > LONG_KM;
const isRated = (area) => area.snowReliability !== undefined;
const hasDepth = (area) => area.snowDepth !== undefined;

function read(file) {
    const { items } = JSON.parse(readFileSync(file, 'utf8'));
    if (!items.some(isRated))
        throw new Error(`${file}: no ski area has a rating, so the server was still calculating or has no past winters`);
    return items;
}

const count = (areas, has) => {
    const n = areas.filter(has).length;
    return areas.length === 0 ? '–' : `${n} of ${areas.length} (${Math.round((100 * n) / areas.length)} %)`;
};

function row(name, areas, before) {
    const long = areas.filter(isLong);
    const cells = [name, count(long, isRated)];
    if (before) cells.push(String(before.filter(isLong).filter(isRated).length));
    cells.push(count(long, hasDepth), count(areas, isRated));
    if (before) cells.push(String(before.filter(isRated).length));
    return `| ${cells.join(' | ')} |`;
}

const [file, fileBefore] = process.argv.slice(2);
if (!file) throw new Error('Usage: node coverage.mjs <list.json> [<list-before.json>]');
const areas = read(file);
const before = fileBefore && read(fileBefore);

const countries = Map.groupBy(areas, (area) => area.country);
const isListed = (country) => (countries.get(country)?.filter(isLong).length ?? 0) >= MIN_LONG_AREAS;
const listed = [...countries.keys()]
    .filter(isListed)
    .sort((a, b) => countries.get(b).filter(isLong).length - countries.get(a).filter(isLong).length);
const columns = [
    'Country',
    `> ${LONG_KM} km: rating`,
    ...(before ? ['before'] : []),
    `> ${LONG_KM} km: current depth`,
    'All sizes: rating',
    ...(before ? ['before'] : []),
];
console.log(`| ${columns.join(' | ')} |\n|${columns.map(() => '---|').join('')}`);
for (const country of listed) {
    console.log(row(country, countries.get(country), before && before.filter((area) => area.country === country)));
}
const isOther = (area) => !isListed(area.country);
console.log(row('Others', areas.filter(isOther), before && before.filter(isOther)));
console.log(row('**Total**', areas, before));

if (before) {
    const ratedBefore = new Set(before.filter(isRated).map(({ id }) => id));
    const ratedNow = new Set(areas.filter(isRated).map(({ id }) => id));
    const names = (list) =>
        list
            .sort((a, b) => runsKm(b) - runsKm(a))
            .map((area) => `${area.name} (${area.countryCode}, ${Math.round(runsKm(area))} km)`)
            .join(', ') || 'none';
    const gained = areas.filter(({ id }) => ratedNow.has(id) && !ratedBefore.has(id));
    const lost = before.filter(({ id }) => ratedBefore.has(id) && !ratedNow.has(id));
    console.log(
        `\nNew ratings: ${gained.length}, ${gained.filter(isLong).length} of them > ${LONG_KM} km: ${names(gained.filter(isLong))}`
    );
    console.log(`Lost ratings: ${lost.length}: ${names(lost)}`);
}
