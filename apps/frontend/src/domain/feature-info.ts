import type { BuildingOutline, LiftStationOutline } from './building-blocks';
import { cableProfile } from './cable-profile';
import type { TrackPoint } from './descent-track';
import { type ElevationProfile, distancesAlong, elevationProfile } from './elevation-profile';
import { type Point2, cableLines, clipToBounds, densify, project, pylonLines, sampleSpacing } from './feature-layers';
import { withTags, yesNoTag } from './feature-tags';
import type { Vec3 } from './geo';
import type { Label, PinIcon } from './labels';
import { LocalProjection } from './local-projection';
import type { HexColor, LiftStyle, PisteStyle } from './rendering-style';
import { type ProfilePoint, longestDescent } from './run-descent';
import type { RunConvention } from './ski-area';
import { type DifficultyEstimate, type SkiFeature, type SkiLift, type SkiRun, isAerialLift } from './ski-feature';
import { difficultyName, difficultyRank, runColor } from './ski-feature-style';
import { type TerrainModel, terrainHeightAt } from './terrain-model';
import { DEFAULT_UNITS, type UnitSystem, formatElevation, formatLength, formatSpeed } from './units';

/** Symbol of a fact in the details panel; the renderer of the panel draws it. */
export type FactIcon =
    | 'length'
    | 'elevation'
    | 'time'
    | 'speed'
    | 'capacity'
    | 'heating'
    | 'hood'
    | 'detachable'
    | 'grooming'
    | 'floodlit'
    | 'spaces'
    | 'fee'
    | 'lines'
    | 'departures'
    | 'shelter'
    | 'bench'
    | 'lit'
    | 'wheelchair'
    | 'operator'
    | 'network'
    | 'park-ride'
    | 'website'
    | 'phone'
    | 'terrace'
    | 'vegetarian'
    | 'vegan'
    | 'email'
    | 'address'
    | 'rental'
    | 'repair'
    | 'sports'
    | 'brand'
    | 'speciality'
    | 'indoor'
    | 'estimate';

/** One line of the details panel, e.g. `Length` – `1.8 km`. */
export interface FeatureFact {
    icon: FactIcon;
    label: string;
    value: string;
    /** The value links there (a website, opened in a new tab, or a `tel:` or `mailto:` link). */
    href?: string;
    /** A bus line at a stop: the id of its entry in `FeatureTarget.busLines`, highlighted on demand (FR-FEAT-020). */
    busLineId?: string;
}

/** A main figure of a feature, shown large, e.g. `3.3 km` – `Length`. */
export interface KeyFigure {
    label: string;
    value: string;
}

/** A property that needs no value, e.g. `Floodlit`; the panel shows all of them in one line. */
export interface FeatureTag {
    icon: FactIcon;
    label: string;
}

/** Kinds of things to hover and select, in the order they win when several are under the pointer. */
export const FEATURE_KINDS = ['restaurant', 'ski-service', 'medical', 'transport', 'lift', 'run'] as const;
export type FeatureKind = (typeof FEATURE_KINDS)[number];

/** What the hover flag and the details panel show about a lift, a run, a restaurant, a ski service, a medical place or a transport stop (FR-FEAT-008). */
export interface FeatureInfo {
    kind: FeatureKind;
    /** Symbol of the pin on its flag. */
    icon: PinIcon;
    title: string;
    /** Number of a named lift or run, shown before its title in the panel (an unnamed one has it in the title). */
    ref?: string;
    /** Short line for the flag, e.g. `Chair lift · 8 seats · 4:30 min`. */
    subtitle: string;
    /** Kind line of the panel, e.g. `Chair lift` or `Run · Easy / Intermediate`. */
    category: string;
    /** Colours of the feature, each once; for a run by height (the colour of its highest piece first). */
    colors: HexColor[];
    /** The main figures of a lift or run, at most three, below the title. */
    keyFigures?: KeyFigure[];
    facts: FeatureFact[];
    /** Shown above the facts: yes/no properties and a run's grooming. */
    tags?: FeatureTag[];
    /** Of a run's longest descent (FR-FEAT-021). */
    elevationProfile?: ElevationProfile;
    /** A bus stop's lines, each linked from its fact (`FeatureFact.busLineId`, FR-FEAT-020). */
    busLines?: BusLineInfo[];
}

/**
 * Something the pointer can hover and select: one lift, the pieces of one run or a restaurant (FR-FEAT-008). `lines` are in the
 * local frame (cables at their height, runs on the surface) and serve for picking and highlighting. Runs mapped as
 * areas are left out: their centre lines carry more data, and switching between area and line while hovering is
 * irritating.
 */
export interface FeatureTarget {
    id: string;
    info: FeatureInfo;
    lines: Vec3[][];
    /** Colour of every line, as drawn (a run's pieces by their own difficulty). */
    lineColors: HexColor[];
    /**
     * Lines the pointer is matched against, each a band of `pickHalfWidthM` to either side: an aerial lift is picked
     * by the middle between its cables, so hovering between them hits it too; a run by its centre line with the width
     * of its drawn band.
     */
    pickLines: Vec3[][];
    pickHalfWidthM: number;
    /** Solids the pointer hits anywhere inside (e.g. a restaurant's house); the flag stands on `anchor`. */
    pickAreas?: PickArea[];
    /** Pins of the target (a restaurant's, a lift's stations): hit within their radius, before its lines. */
    pickPins?: PickPin[];
    /**
     * A stop's bus lines (FR-FEAT-020): the ways of each line in the region, on the terrain; not part of the highlight,
     * shown one at a time when its fact is chosen in the details panel.
     */
    busLines?: BusLineWays[];
    /** An aerial lift: its stations get pins. */
    aerial?: boolean;
    /**
     * The highlight grows from this point to its full size when shown (the ring around a restaurant or bus stop without a
     * house), scaled about it in all three axes: on an even slope the shrunken ring still lies on the terrain.
     */
    growFrom?: Vec3;
    /** Fixed foot of the flag, wherever the target is hit (e.g. a restaurant's roof); else the picked point. */
    flagAnchor?: Vec3;
    /** A run's longest descent on the map: where the places of its elevation profile are (FR-FEAT-021). */
    track?: TrackPoint[];
}

/** The ways of one bus line (both directions) in the region, and where the pins of its stops stand. */
export interface BusLineWays {
    id: string;
    lines: Vec3[][];
    /** The stops of the line in the region, each once: their target and the foot of their pin (roof or ground). */
    stops: { targetId: string; position: Vec3 }[];
}

/** A bus line at a stop, for its panel (FR-FEAT-020): its directions with their stops in the region in order. */
export interface BusLineInfo {
    id: string;
    /** `Line 40`, else the route's name. */
    label: string;
    /** The stop whose panel links the line. */
    stopTargetId: string;
    directions: BusLineDirection[];
}

export interface BusLineDirection {
    from?: string;
    to?: string;
    /** Stops in the region in the order of the route: their target (to mark the shown stop) and title. */
    stops: { targetId: string; title: string }[];
}

/** A pin of a target; hovered there, the flag stands on it and shows `title` (e.g. a lift's station) if given. */
export interface PickPin {
    position: Vec3;
    title?: string;
}

/** A solid hit inside the screen hull of its `corners`; the flag stands on `anchor` and shows `title` if given. */
export interface PickArea {
    corners: Vec3[];
    anchor: Vec3;
    title?: string;
}

/** Lines are lifted this far above the drawn ones, so that the highlight is not hidden by them. */
const HIGHLIGHT_LIFT_M = 1.5;
/** Pieces of unnamed runs closer than this at an end belong together. */
const CONNECT_DISTANCE_M = 25;
/**
 * Pieces sharing a name or number belong together up to this gap: OSM pieces of one run often end short of each
 * other (e.g. run 10c in Obertauern, 63 m), while runs sharing a number in different parts of a ski area are far apart.
 */
const NAMED_CONNECT_DISTANCE_M = 150;
/** Gradients are measured over this horizontal distance (shorter dips and bumps of the DEM are smoothed out). */
const GRADIENT_WINDOW_M = 30;
/** At most this many colour dots in the details panel. */
const MAX_RUN_COLORS = 3;

/** Targets of the lifts: every lift on its own. */
export function buildLiftTargets(
    features: readonly SkiFeature[],
    model: TerrainModel,
    style: LiftStyle,
    units: UnitSystem = DEFAULT_UNITS
): FeatureTarget[] {
    const projection = new LocalProjection(model.origin);
    const spacing = sampleSpacing(model);
    const groundY = (p: Point2): number => terrainHeightAt(model, p.x, p.z);
    const lifts = features.filter((feature): feature is SkiLift => feature.kind === 'lift');
    return lifts.flatMap((lift, index) => {
        const aerial = isAerialLift(lift);
        const lines: Vec3[][] = [];
        const pickLines: Vec3[][] = [];
        const ground: Vec3[][] = [];
        for (const line of lift.lines) {
            const points = project(line, projection);
            if (points.length < 2) continue;
            ground.push(points.map((p) => ({ x: p.x, y: groundY(p), z: p.z })));
            if (aerial) {
                const tops = cableProfile(points, groundY, {
                    stationHeight: style.cableHeight,
                    minPylonHeight: style.pylonMinHeight,
                    maxPylonHeight: style.pylonMaxHeight,
                    clearance: style.cableClearance,
                    spacing,
                });
                // both cables, as drawn; picked by the line between them (spacing 0 gives it twice)
                lines.push(...cableLines(points, tops, style.cableSpacing, model));
                // the pylons too: highlighted, not picked
                lines.push(...pylonLines(points, tops, style.cableSpacing, model));
                const middle = cableLines(points, tops, 0, model);
                pickLines.push(...middle.slice(0, middle.length / 2));
            } else {
                for (const piece of clipToBounds(points, model.bounds)) {
                    const line = densify(piece, spacing * 2).map((p) => ({
                        x: p.x,
                        y: groundY(p) + style.surfaceOffset + HIGHLIGHT_LIFT_M,
                        z: p.z,
                    }));
                    lines.push(line);
                    pickLines.push(line);
                }
            }
        }
        if (lines.length === 0) return [];
        const info = liftInfo(lift, ground, model.verticalExaggeration, style.color, units);
        return [
            {
                id: `lift-${index}`,
                info,
                lines,
                lineColors: lines.map(() => style.color),
                pickLines,
                pickHalfWidthM: aerial ? style.cableSpacing / 2 : 0,
                ...(aerial && { aerial: true }),
            },
        ];
    });
}

/** Names of the stations, put after the lift's name on their pins and flags when OSM names none. */
const STATION_NAMES = { bottom: 'Bottom station', top: 'Top station' } as const;

/**
 * Title of a lift station's pin and flag: the station's own OSM name (e.g. `Talstation Uga-Express`), else the lift's
 * name and the end (`Uga-Express – Bottom station`). An OSM name that only repeats the lift's name (or the names of the
 * lifts sharing the station, `;`-separated) tells less than the end and is not taken.
 */
export function stationTitle(liftTitle: string, end: keyof typeof STATION_NAMES, stationName: string | undefined): string {
    const name = stationName?.trim();
    const normalised = (value: string): string => value.trim().toLowerCase();
    const repeatsLift = name !== undefined && name.split(';').some((part) => normalised(part) === normalised(liftTitle));
    return name && !repeatsLift ? name : `${liftTitle} – ${STATION_NAMES[end]}`;
}

/**
 * Pins on the recognised station buildings of the aerial lifts (FR-FEAT-008), always shown, unlike the pin on the
 * flag of a hovered lift; surface lifts lie flat on the ground and get none. A station building belongs to the lift
 * end nearest to its footprint, within `STATION_DISTANCE_M`; one pin per lift end, on the roof centre of its nearest
 * building. Like a restaurant's house, the building and the pin are hit as part of the lift (`pickAreas`, `pickPins`),
 * the flag then stands on the pin and names the station. The pins carry the lift's id as `targetId`. Without
 * `withPins`, only the buildings are hit.
 */
export function buildLiftStationPins(
    targets: readonly FeatureTarget[],
    stations: readonly BuildingOutline[],
    color: HexColor,
    withPins = true
): { targets: FeatureTarget[]; pins: Label[] } {
    const ends = targets.flatMap((target) => {
        if (target.info.kind !== 'lift' || !target.aerial) return [];
        const line = [...target.pickLines].sort((a, b) => horizontalLength(b) - horizontalLength(a))[0];
        const first = line?.[0];
        const last = line?.at(-1);
        if (!first || !last) return [];
        const [bottom, top] = first.y <= last.y ? [first, last] : [last, first];
        return [
            { target, end: 'bottom' as const, point: bottom },
            { target, end: 'top' as const, point: top },
        ];
    });
    // the nearest building of every lift end
    const chosen = new Map<(typeof ends)[number], { station: BuildingOutline; distance: number }>();
    for (const station of stations) {
        let nearest: { end: (typeof ends)[number]; distance: number } | undefined;
        for (const end of ends) {
            const distance = distanceToFootprint(end.point, station.footprint);
            if (distance <= STATION_DISTANCE_M && (!nearest || distance < nearest.distance)) nearest = { end, distance };
        }
        if (!nearest) continue;
        const current = chosen.get(nearest.end);
        if (!current || nearest.distance < current.distance) chosen.set(nearest.end, { station, distance: nearest.distance });
    }
    const pins: Label[] = [];
    const hits = new Map<FeatureTarget, { pickPins: PickPin[]; pickAreas: PickArea[] }>();
    for (const end of ends) {
        const station = chosen.get(end)?.station;
        if (!station) continue;
        const position = { x: station.center.x, y: station.top, z: station.center.z };
        const title = stationTitle(end.target.info.title, end.end, station.name);
        const own = hits.get(end.target) ?? { pickPins: [], pickAreas: [] };
        own.pickAreas.push({ corners: station.corners, anchor: position, title });
        if (withPins) {
            own.pickPins.push({ position, title });
            pins.push({
                id: `${end.target.id}:${end.end}`,
                targetId: end.target.id,
                kind: 'pin',
                icon: end.target.info.icon,
                color,
                position,
                title,
                priority: 0,
            });
        }
        hits.set(end.target, own);
    }
    return {
        targets: targets.map((target) => {
            const own = hits.get(target);
            if (!own) return target;
            return { ...target, pickAreas: own.pickAreas, ...(own.pickPins.length > 0 && { pickPins: own.pickPins }) };
        }),
        pins,
    };
}

/** Targets of the runs: the pieces of one run together (`groupRuns`), by their centre lines only. */
export function buildRunTargets(
    features: readonly SkiFeature[],
    model: TerrainModel,
    style: PisteStyle,
    units: UnitSystem = DEFAULT_UNITS,
    convention?: RunConvention
): FeatureTarget[] {
    const projection = new LocalProjection(model.origin);
    const spacing = sampleSpacing(model);
    const runs = features.filter((feature): feature is SkiRun => feature.kind === 'run' && !feature.tunnel && !feature.isArea);
    const projected = runs.map((run) => run.lines.map((line) => project(line, projection)));
    return groupRuns(runs, projected).flatMap((members, index) => {
        const lines: Vec3[][] = [];
        const lineColors: HexColor[] = [];
        for (const member of members) {
            const color = runColor(runs[member]!, style.colors, convention);
            for (const points of projected[member]!) {
                for (const piece of clipToBounds(points, model.bounds)) {
                    lines.push(drape(densify(piece, spacing * 2), model, style.offset));
                    lineColors.push(color);
                }
            }
        }
        if (lines.length === 0) return [];
        const runsOfGroup = members.map((member) => runs[member]!);
        const offset = style.offset + HIGHLIGHT_LIFT_M;
        const profile = measureProfiles(lines, model.verticalExaggeration, offset);
        const info = runInfo(runsOfGroup, profile, (run) => runColor(run, style.colors, convention), units);
        return [
            {
                id: `run-${index}`,
                info: { ...info, colors: colorsByHeight(lines, lineColors) },
                lines,
                lineColors,
                pickLines: lines,
                // the band drawn around a run (its estimated width), so hovering anywhere on it hits the run
                pickHalfWidthM: style.estimatedWidth / 2,
                ...(profile && { track: trackOf(profile.path, model.verticalExaggeration, offset) }),
            },
        ];
    });
}

/** The descent back in the local frame (`measureProfiles` the other way round), with the distances of its elevation profile. */
function trackOf(path: readonly ProfilePoint[], exaggeration: number, offset: number): TrackPoint[] {
    const distances = distancesAlong(path);
    return path.map(({ x, z, h }, i) => ({ position: { x, y: h * exaggeration + offset, z }, distanceM: distances[i]! }));
}

/**
 * Every colour once, ordered by the highest point of its pieces: the colour at the top of the run first; at most
 * `MAX_RUN_COLORS` (more are very rare, e.g. cross-country trails, and would not fit the panel).
 */
function colorsByHeight(lines: readonly Vec3[][], lineColors: readonly HexColor[]): HexColor[] {
    const top = new Map<HexColor, number>();
    lines.forEach((line, i) => {
        const color = lineColors[i]!;
        const highest = Math.max(...line.map((p) => p.y));
        top.set(color, Math.max(top.get(color) ?? -Infinity, highest));
    });
    return [...top]
        .sort((a, b) => b[1] - a[1])
        .map(([color]) => color)
        .slice(0, MAX_RUN_COLORS);
}

/**
 * Pieces of the same run, as indices into `runs` (OSM splits a run into many ways): pieces with the same key
 * (`groupKey`: number, else name) that come within `NAMED_CONNECT_DISTANCE_M` of each other; two "Run 1" in different
 * parts of a ski area stay apart. Pieces without name and number belong together where they touch
 * (`CONNECT_DISTANCE_M`) and have the same difficulty.
 */
export function groupRuns(runs: readonly SkiRun[], lines: readonly (readonly Point2[])[][]): number[][] {
    const parent = runs.map((_, i) => i);
    const find = (i: number): number => {
        while (parent[i] !== i) i = parent[i] = parent[parent[i]!]!;
        return i;
    };
    const byKey = new Map<string, number[]>();
    runs.forEach((run, i) => {
        const key = groupKey(run);
        const list = byKey.get(key) ?? [];
        list.push(i);
        byKey.set(key, list);
    });
    for (const [key, members] of byKey) {
        const distance = key.startsWith('unnamed:') ? CONNECT_DISTANCE_M : NAMED_CONNECT_DISTANCE_M;
        for (let a = 0; a < members.length; a++) {
            for (let b = a + 1; b < members.length; b++) {
                const [i, j] = [members[a]!, members[b]!];
                if (find(i) !== find(j) && touch(lines[i]!, lines[j]!, distance)) parent[find(i)] = find(j);
            }
        }
    }
    const groups = new Map<number, number[]>();
    runs.forEach((_, i) => {
        const root = find(i);
        const list = groups.get(root) ?? [];
        list.push(i);
        groups.set(root, list);
    });
    return [...groups.values()];
}

/**
 * A run joins others by its number, which is more specific than the name (Obertauern: "Panorama" is 10a to 10d, one
 * piece of 10c is misspelt "Panorma"); without a number by its name, whatever the difficulty of the pieces (a run may
 * change colour on its way). Without both, by use and difficulty.
 */
export function groupKey(run: SkiRun): string {
    const ref = run.ref?.trim().toLowerCase();
    if (ref) return `ref:${ref}`;
    const name = run.name?.trim().toLowerCase();
    return name ? `name:${name}` : `unnamed:${run.uses.join(',')}:${run.difficulty ?? ''}`;
}

/** An end of one piece lies within `distance` of the other piece, or the other way round. */
function touch(a: readonly (readonly Point2[])[], b: readonly (readonly Point2[])[], distance: number): boolean {
    return endsNear(a, b, distance) || endsNear(b, a, distance);
}

function endsNear(from: readonly (readonly Point2[])[], to: readonly (readonly Point2[])[], distance: number): boolean {
    for (const line of from) {
        for (const end of [line[0], line.at(-1)]) {
            if (!end) continue;
            for (const other of to) {
                for (let i = 0; i < other.length; i++) {
                    const a = other[i]!;
                    const b = other[Math.min(i + 1, other.length - 1)]!;
                    if (distanceToSegment(end, a, b) <= distance) return true;
                }
            }
        }
    }
    return false;
}

function distanceToSegment(p: Point2, a: Point2, b: Point2): number {
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const lengthSq = dx * dx + dz * dz;
    const t = lengthSq > 0 ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.z - a.z) * dz) / lengthSq)) : 0;
    return Math.hypot(p.x - (a.x + t * dx), p.z - (a.z + t * dz));
}

function drape(points: readonly Point2[], model: TerrainModel, offset: number): Vec3[] {
    return points.map((p) => ({ x: p.x, y: terrainHeightAt(model, p.x, p.z) + offset + HIGHLIGHT_LIFT_M, z: p.z }));
}

/** A station belongs to a lift only if an end of the lift lies this close to its footprint. */
const STATION_DISTANCE_M = 40;
/** Lifts whose ends are this close to equally near share a station (e.g. two lifts leaving one building). */
const SHARED_STATION_M = 3;

/**
 * Outline edges of the stations of a lift target (FR-FEAT-008). A station belongs to the lift whose end is nearest to
 * its footprint (0 inside it), within `STATION_DISTANCE_M`; lifts starting close to each other thus each get their own
 * building. Lifts ending in the same building (all within `SHARED_STATION_M` of the nearest) share it.
 */
export function stationEdgesOf(
    target: FeatureTarget,
    allTargets: readonly FeatureTarget[],
    stations: readonly LiftStationOutline[]
): Vec3[][] {
    if (target.info.kind !== 'lift') return [];
    const lifts = allTargets.filter((t) => t.info.kind === 'lift');
    const distanceOf = (lift: FeatureTarget, station: LiftStationOutline): number =>
        Math.min(...lift.pickLines.flatMap((line) => [line[0]!, line.at(-1)!]).map((end) => distanceToFootprint(end, station.footprint)));
    return stations
        .filter((station) => {
            const own = distanceOf(target, station);
            if (own > STATION_DISTANCE_M) return false;
            const nearest = Math.min(...lifts.map((lift) => distanceOf(lift, station)));
            return own <= nearest + SHARED_STATION_M;
        })
        .flatMap((station) => station.edges);
}

/** Distance from a point to a footprint on the x/z plane, 0 inside it. */
function distanceToFootprint(p: { x: number; z: number }, ring: readonly Point2[]): number {
    let inside = false;
    let distance = Infinity;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
        const a = ring[i]!;
        const b = ring[j]!;
        if (a.z > p.z !== b.z > p.z && p.x < ((b.x - a.x) * (p.z - a.z)) / (b.z - a.z) + a.x) inside = !inside;
        distance = Math.min(distance, distanceToSegment(p, a, b));
    }
    return inside ? 0 : distance;
}

// --- lifts ---------------------------------------------------------------------------------------------------------

const LIFT_TYPE_NAMES: Readonly<Record<string, string>> = {
    'cable_car': 'Cable car',
    'gondola': 'Gondola',
    'mixed_lift': 'Combined lift',
    'chair_lift': 'Chair lift',
    'drag_lift': 'Drag lift',
    't-bar': 'T-bar',
    'j-bar': 'J-bar',
    'platter': 'Platter lift',
    'rope_tow': 'Rope tow',
    'magic_carpet': 'Magic carpet',
    'zip_line': 'Zip line',
    'funicular': 'Funicular',
    'railway': 'Railway',
};

/** Seats on chairs, places in cabins. */
const CHAIR_TYPES = new Set(['chair_lift', 'mixed_lift']);
const CABIN_TYPES = new Set(['cable_car', 'gondola', 'funicular', 'railway']);

/** What the occupancy of a lift counts; a T-bar or platter lift has neither seats nor cabins. */
function occupancyLabel(liftType = ''): string {
    if (CHAIR_TYPES.has(liftType)) return 'Seats';
    return CABIN_TYPES.has(liftType) ? 'Persons per cabin' : 'Persons';
}

/** Lift types with their own symbol; other lifts (cable cars, gondolas, ...) show a cable car. */
const LIFT_ICONS: Readonly<Record<string, PinIcon>> = {
    'chair_lift': 'chair-lift',
    // combined lifts with chairs and cabins
    'mixed_lift': 'chair-lift',
    'drag_lift': 'drag-lift',
    'rope_tow': 'drag-lift',
    'magic_carpet': 'drag-lift',
    't-bar': 't-bar-lift',
    'j-bar': 'j-bar-lift',
    'platter': 'platter-lift',
    // on rails
    'funicular': 'train',
    'railway': 'train',
};

export function liftTypeName(liftType: string | undefined): string {
    if (liftType === undefined) return 'Lift';
    return LIFT_TYPE_NAMES[liftType] ?? capitalise(liftType.replace(/[_-]/g, ' '));
}

function sameText(a: string, b: string | undefined): boolean {
    return a.trim().toLowerCase() === b?.trim().toLowerCase();
}

/** Whether the name already has the number as a word of its own: `5 Familienabfahrt` has 5, `Bahn A1` does not have 1. */
function containsNumber(name: string, ref: string): boolean {
    const number = ref.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return new RegExp(`(?<![\\p{L}\\p{N}])${number}(?![\\p{L}\\p{N}])`, 'iu').test(name);
}

function liftInfo(lift: SkiLift, ground: readonly Vec3[][], exaggeration: number, color: HexColor, units: UnitSystem): FeatureInfo {
    const type = liftTypeName(lift.liftType);
    const { ref } = lift;
    // a name that is only the number says nothing more than the number
    const name = lift.name !== undefined && !sameText(lift.name, ref) ? lift.name : undefined;
    const title = name ?? (ref !== undefined ? `${type} ${ref}` : type);
    // the longest line is the lift itself; others are rare extra pieces
    const line = [...ground].sort((a, b) => horizontalLength(b) - horizontalLength(a))[0] ?? [];
    const first = line[0];
    const last = line.at(-1);
    const lengthM = slopeLength(line, exaggeration);
    const bottomM = first && last ? Math.min(first.y, last.y) / exaggeration : undefined;
    const topM = first && last ? Math.max(first.y, last.y) / exaggeration : undefined;
    const seats =
        lift.occupancy !== undefined ? `${lift.occupancy} ${CHAIR_TYPES.has(lift.liftType ?? '') ? 'seats' : 'persons'}` : undefined;
    const duration = lift.durationS !== undefined ? formatDuration(lift.durationS) : undefined;

    const facts: FeatureFact[] = [];
    const add = (icon: FactIcon, label: string, value: string | undefined): void => {
        if (value !== undefined) facts.push({ icon, label, value });
    };
    // what a skier asks first: how many ride together, how long and how far up
    const keyFigures: KeyFigure[] = [
        ...(lift.occupancy !== undefined ? [{ label: occupancyLabel(lift.liftType), value: String(lift.occupancy) }] : []),
        ...(duration !== undefined ? [{ label: 'Ride time', value: duration }] : []),
        ...(topM !== undefined && bottomM !== undefined ? [{ label: 'Vertical', value: formatElevation(topM - bottomM, units) }] : []),
    ];
    add('length', 'Length', lengthM > 0 ? formatLength(lengthM, units) : undefined);
    add(
        'elevation',
        'Stations',
        topM !== undefined && bottomM !== undefined ? `${formatElevation(bottomM, units)} → ${formatElevation(topM, units)}` : undefined
    );
    add('capacity', 'Capacity', lift.capacity !== undefined ? `${formatNumber(lift.capacity)} persons/h` : undefined);
    add('speed', 'Speed', lift.durationS && lengthM > 0 ? formatSpeed(lengthM / lift.durationS, units) : undefined);

    return {
        kind: 'lift',
        icon: LIFT_ICONS[lift.liftType ?? ''] ?? 'lift',
        title,
        ...(ref !== undefined && name !== undefined && !containsNumber(name, ref) && { ref }),
        subtitle: [type, seats, duration].filter((part) => part !== undefined).join(' · '),
        category: type,
        colors: [color],
        ...(keyFigures.length > 0 && { keyFigures }),
        facts,
        // equipment a lift lacks unless mapped: only when present
        ...withTags(
            yesNoTag('heating', lift.heating, 'Heated seats'),
            yesNoTag('hood', lift.bubble, 'Weather hood'),
            yesNoTag('detachable', lift.detachable, 'Detachable')
        ),
    };
}

// --- runs ----------------------------------------------------------------------------------------------------------

const USE_NAMES: Readonly<Record<string, string>> = {
    downhill: 'Run',
    nordic: 'Cross-country trail',
    skitour: 'Ski touring route',
    sled: 'Sledding run',
    hike: 'Winter hiking trail',
    snow_park: 'Snow park',
    playground: 'Ski playground',
    connection: 'Connection',
    fatbike: 'Fat bike trail',
};

const GROOMING_NAMES: Readonly<Record<string, string>> = {
    'classic': 'Groomed',
    'skating': 'Groomed (skating)',
    'classic+skating': 'Groomed (classic and skating)',
    'mogul': 'Moguls',
    'backcountry': 'Not groomed',
    'scooter': 'Scooter track',
};

/** What a difficulty was estimated from (`withEstimatedDifficulties`), for the details panel. */
const ESTIMATE_NAMES: Readonly<Record<DifficultyEstimate, string>> = {
    area: 'the piste area',
    run: 'other parts of the run',
    neighbours: 'the adjoining runs',
    gradient: 'the gradient',
};

function runInfo(
    runs: readonly SkiRun[],
    profile: Profile | undefined,
    colorOf: (run: SkiRun) => HexColor,
    units: UnitSystem
): FeatureInfo {
    const first = runs[0]!;
    const ref = runs.find((run) => run.ref !== undefined)?.ref;
    // a name that is only the number says nothing more than the number
    const name = runs.find((run) => run.name !== undefined && !sameText(run.name, ref))?.name;
    const use = first.uses.map((u) => USE_NAMES[u]).find((u) => u !== undefined) ?? 'Run';
    // every difficulty of the pieces, the easiest first
    const byDifficulty = [...runs].sort((a, b) => difficultyRank(a) - difficultyRank(b));
    const difficulties = [...new Set(byDifficulty.flatMap((run) => (run.difficulty !== undefined ? [run.difficulty] : [])))];
    // a difficulty that no piece has from OSM is marked as estimated
    const estimated = (d: string): boolean => runs.every((run) => run.difficulty !== d || run.difficultyEstimate !== undefined);
    const difficulty =
        difficulties.length > 0
            ? difficulties.map((d) => `${difficultyName(d)}${estimated(d) ? ' (estimated)' : ''}`).join(' / ')
            : undefined;
    const estimates = [...new Set(runs.flatMap((run) => (run.difficultyEstimate !== undefined ? [run.difficultyEstimate] : [])))];
    const colors = [...new Set(byDifficulty.map(colorOf))];
    const plainDifficulty = difficulties.length > 0 ? difficulties.map(difficultyName).join(' / ') : undefined;
    const title =
        name ?? (ref !== undefined ? `${use} ${ref}` : plainDifficulty !== undefined ? `${plainDifficulty} ${use.toLowerCase()}` : use);
    const grooming = runs.map((run) => run.grooming).find((g) => g !== undefined);

    const facts: FeatureFact[] = [];
    const add = (icon: FactIcon, label: string, value: string | undefined): void => {
        if (value !== undefined) facts.push({ icon, label, value });
    };
    add(
        'estimate',
        'Difficulty',
        estimates.length > 0 ? `Estimated from ${estimates.map((e) => ESTIMATE_NAMES[e]).join(', ')}` : undefined
    );

    const lengthText = profile ? formatLength(profile.lengthM, units) : undefined;
    const heights = profile && elevationProfile(profile.path, units);
    return {
        kind: 'run',
        icon: 'run',
        title,
        ...(ref !== undefined && name !== undefined && !containsNumber(name, ref) && { ref }),
        subtitle: [difficulty ?? (use !== 'Run' ? use : undefined), lengthText].filter((part) => part !== undefined).join(' · '),
        category: difficulty !== undefined ? `${use} · ${difficulty}` : use,
        colors,
        ...(profile && {
            keyFigures: [
                { label: 'Length', value: formatLength(profile.lengthM, units) },
                { label: 'Vertical', value: formatElevation(profile.dropM, units) },
                { label: 'Ø / max gradient', value: `${percent(profile.meanGradient)} / ${percent(profile.maxGradient)} %` },
            ],
        }),
        facts,
        ...withTags(
            grooming !== undefined ? { icon: 'grooming', label: GROOMING_NAMES[grooming] ?? capitalise(grooming) } : undefined,
            // only when present, like the equipment of a lift
            yesNoTag(
                'floodlit',
                runs.some((run) => run.lit === true),
                'Floodlit'
            )
        ),
        ...(heights && { elevationProfile: heights }),
    };
}

interface Profile {
    /** Of the longest descent (`longestDescent`), along the slope. */
    lengthM: number;
    /** Mean gradient (rise over run) along the longest descent. */
    meanGradient: number;
    /** Steepest part of any piece. */
    maxGradient: number;
    /** Between the highest and the lowest point of the longest descent. */
    dropM: number;
    /** The longest descent from top to bottom. */
    path: ProfilePoint[];
}

/** Length, elevations and gradients of draped lines (scene heights, exaggerated and raised by `offset`). */
function measureProfiles(lines: readonly Vec3[][], exaggeration: number, offset: number): Profile | undefined {
    const pieces = lines.map((line) => line.map((p) => ({ x: p.x, z: p.z, h: (p.y - offset) / exaggeration })));
    const descent = longestDescent(pieces, NAMED_CONNECT_DISTANCE_M);
    if (!descent || descent.horizontalLengthM <= 0) return undefined;
    const meanGradient = descent.climbAndDropM / descent.horizontalLengthM;
    let maxGradient = meanGradient;
    for (const piece of pieces) {
        const along = [0];
        for (let i = 1; i < piece.length; i++) {
            along.push(along[i - 1]! + Math.hypot(piece[i]!.x - piece[i - 1]!.x, piece[i]!.z - piece[i - 1]!.z));
        }
        // gradient over a window ahead of every point
        let j = 0;
        for (let i = 0; i < piece.length; i++) {
            while (j < piece.length - 1 && along[j]! - along[i]! < GRADIENT_WINDOW_M) j++;
            const run = along[j]! - along[i]!;
            if (run < GRADIENT_WINDOW_M / 2) break;
            maxGradient = Math.max(maxGradient, Math.abs(piece[j]!.h - piece[i]!.h) / run);
        }
    }
    return { lengthM: descent.slopeLengthM, meanGradient, maxGradient, dropM: descent.topM - descent.bottomM, path: descent.path };
}

// --- formatting ----------------------------------------------------------------------------------------------------

function horizontalLength(line: readonly Vec3[]): number {
    let length = 0;
    for (let i = 1; i < line.length; i++) length += Math.hypot(line[i]!.x - line[i - 1]!.x, line[i]!.z - line[i - 1]!.z);
    return length;
}

/** Length along the slope (heights unexaggerated). */
function slopeLength(line: readonly Vec3[], exaggeration: number): number {
    let length = 0;
    for (let i = 1; i < line.length; i++) {
        const a = line[i - 1]!;
        const b = line[i]!;
        length += Math.hypot(b.x - a.x, (b.y - a.y) / exaggeration, b.z - a.z);
    }
    return length;
}

export function formatDuration(seconds: number): string {
    const s = Math.round(seconds);
    return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')} min`;
}

const formatNumber = (value: number): string => Math.round(value).toLocaleString('en-GB');

const percent = (share: number): number => Math.round(share * 100);

const capitalise = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1);
