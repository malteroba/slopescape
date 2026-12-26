import type { TrackPoint } from '@/domain/feature-info/descent-track';
import { type ProfilePoint, distancesAlong, elevationProfile } from '@/domain/feature-info/elevation-profile';
import type { FeatureInfo, FeatureTarget, KeyFigure, PickArea, PickPin } from '@/domain/feature-info/feature-info';
import { factList, withTags, yesNoTag } from '@/domain/feature-info/feature-tags';
import type { Label, PinIcon } from '@/domain/feature-info/labels';
import { LocalProjection } from '@/domain/geometry/local-projection';
import { distanceToSegment } from '@/domain/geometry/polygon-2d';
import { clipToBounds, densify, project } from '@/domain/geometry/polyline';
import {
    type DifficultyEstimate,
    type RunConvention,
    type SkiFeature,
    type SkiLift,
    type SkiRun,
    isAerialLift,
} from '@/domain/map-data/ski-feature';
import type { BuildingOutline, LiftStationOutline } from '@/domain/map-features/building-blocks';
import type { HexColor } from '@/domain/shared/color';
import type { Vec3 } from '@/domain/shared/geo';
import type { Point2 } from '@/domain/shared/point';
import { DEFAULT_UNITS, type UnitSystem, formatElevation, formatLength, formatSpeed } from '@/domain/shared/units';
import type { LiftStyle, PisteStyle } from '@/domain/style/rendering-style';
import { type TerrainModel, sampleSpacing, terrainHeightAt } from '@/domain/terrain/terrain-model';
import { cableProfile } from './cable-profile';
import { cableLines, pylonLines } from './lifts';
import { type Descent, type RunPart, longestDescents } from './run-descent';
import { runPieces } from './run-pieces';
import { difficultyName, difficultyRank, runColor } from './ski-feature-style';

/** Lines are lifted this far above the drawn ones, so that the highlight is not hidden by them. */
const HIGHLIGHT_LIFT_M = 1.5;
/** Pieces of unnamed runs closer than this at an end belong together. */
export const CONNECT_DISTANCE_M = 25;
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

/**
 * Targets of the runs (`runPieces`), by their centre lines only. A run that forks has one target per longest way through
 * it (`longestDescents`), hit on the parts through which that way is the longest: pointing at a place highlights the
 * longest way through it, and the facts are those of that way.
 */
export function buildRunTargets(
    features: readonly SkiFeature[],
    model: TerrainModel,
    style: PisteStyle,
    units: UnitSystem = DEFAULT_UNITS,
    convention?: RunConvention
): FeatureTarget[] {
    const projection = new LocalProjection(model.origin);
    const spacing = sampleSpacing(model);
    const exaggeration = model.verticalExaggeration;
    const offset = style.offset + HIGHLIGHT_LIFT_M;
    const runs = features.filter((feature): feature is SkiRun => feature.kind === 'run' && !feature.tunnel && !feature.isArea);
    const projected = runs.map((run) => run.lines.map((line) => project(line, projection)));
    const colorOf = (run: SkiRun): HexColor => runColor(run, style.colors, convention);
    const waysOfRuns = runPieces(runs, projected).map(({ members, ref }) => {
        const pieces = members.flatMap((member) =>
            projected[member]!.flatMap((points) =>
                clipToBounds(points, model.bounds).map((piece) => ({
                    run: runs[member]!,
                    points: densify(piece, spacing * 2).map(({ x, z }) => ({ x, z, h: terrainHeightAt(model, x, z) / exaggeration })),
                }))
            )
        );
        const runsOfGroup = members.map((member) => runs[member]!);
        const descents = longestDescents(
            pieces.map(({ points }) => points),
            NAMED_CONNECT_DISTANCE_M,
            runsOfGroup.some((run) => run.uses.includes('downhill'))
        );
        return { pieces, ref, runsOfGroup, descents };
    });
    // a piece shared by several runs is hit for the one with the longest way through it
    const longestThrough = new Map<SkiRun, { index: number; lengthM: number }>();
    waysOfRuns.forEach(({ pieces, descents }, index) => {
        for (const { ownParts, slopeLengthM } of descents) {
            for (const { piece } of ownParts) {
                const { run } = pieces[piece]!;
                if (slopeLengthM > (longestThrough.get(run)?.lengthM ?? 0)) longestThrough.set(run, { index, lengthM: slopeLengthM });
            }
        }
    });
    return waysOfRuns.flatMap(({ pieces, ref, runsOfGroup, descents }, index) => {
        const runId = `run-${index}`;
        return descents.flatMap((descent, way): FeatureTarget[] => {
            const hit = descent.ownParts.filter(({ piece }) => longestThrough.get(pieces[piece]!.run)?.index === index);
            if (hit.length === 0) return [];
            const linesOf = (parts: readonly RunPart[]): Vec3[][] => parts.map(({ points }) => toLocal(points, exaggeration, offset));
            const lines = linesOf(descent.parts);
            const ridden = descent.parts.map(({ piece }) => pieces[piece]!.run);
            const lineColors = ridden.map(colorOf);
            const runsOfWay = runsOfGroup.filter((run) => ridden.includes(run));
            const info = runInfo(runsOfWay, runsOfGroup, ref, profileOf(descent), colorOf, units);
            return [
                {
                    id: `${runId}-${way}`,
                    runId,
                    info: { ...info, colors: colorsByHeight(lines, lineColors) },
                    lines,
                    lineColors,
                    pickLines: linesOf(hit),
                    // the band drawn around a run (its estimated width), so hovering anywhere on it hits the run
                    pickHalfWidthM: style.estimatedWidth / 2,
                    track: trackOf(descent.path, exaggeration, offset),
                },
            ];
        });
    });
}

/** True elevations back in the local frame: exaggerated and raised by `offset`. */
function toLocal(points: readonly ProfilePoint[], exaggeration: number, offset: number): Vec3[] {
    return points.map(({ x, z, h }) => ({ x, y: h * exaggeration + offset, z }));
}

/** The descent in the local frame, with the distances of its elevation profile. */
function trackOf(path: readonly ProfilePoint[], exaggeration: number, offset: number): TrackPoint[] {
    const distances = distancesAlong(path);
    return toLocal(path, exaggeration, offset).map((position, i) => ({ position, distanceM: distances[i]! }));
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
    return groupRunsBy(runs, lines, (run) => [groupKey(run)]).map(({ members }) => members);
}

/** Like `groupRuns`, with any keys per piece: a piece with several is in a group for each. Keys other than `ref:` and `name:` join only where they touch. */
export function groupRunsBy(
    runs: readonly SkiRun[],
    lines: readonly (readonly (readonly Point2[])[])[],
    keysOf: (run: SkiRun) => readonly string[]
): { key: string; members: number[] }[] {
    const byKey = new Map<string, number[]>();
    runs.forEach((run, i) => {
        for (const key of keysOf(run)) byKey.set(key, [...(byKey.get(key) ?? []), i]);
    });
    return [...byKey].flatMap(([key, all]) => {
        const distance = key.startsWith('ref:') || key.startsWith('name:') ? NAMED_CONNECT_DISTANCE_M : CONNECT_DISTANCE_M;
        let groups: number[][] = [];
        for (const i of all) {
            const near = groups.filter((group) => group.some((j) => touch(lines[i]!, lines[j]!, distance)));
            groups = [...groups.filter((group) => !near.includes(group)), [...near.flat(), i].sort((a, b) => a - b)];
        }
        return groups.map((members) => ({ key, members }));
    });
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

    const { facts, add } = factList();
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

/** Facts about the way along `runs` of the run numbered `ref`; the name may be mapped on other pieces of the run only (`group`). */
function runInfo(
    runs: readonly SkiRun[],
    group: readonly SkiRun[],
    ref: string | undefined,
    profile: Profile,
    colorOf: (run: SkiRun) => HexColor,
    units: UnitSystem
): FeatureInfo {
    const first = runs[0]!;
    // a piece shared with another run may have the name of that one
    const alone = (run: SkiRun): boolean => sameText(run.ref ?? '', ref ?? '');
    // a name that is only the number says nothing more than the number
    const name = [...runs.filter(alone), ...group.filter(alone), ...runs, ...group].find(
        (run) => run.name !== undefined && !sameText(run.name, ref)
    )?.name;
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

    const { facts, add } = factList();
    add(
        'estimate',
        'Difficulty',
        estimates.length > 0 ? `Estimated from ${estimates.map((e) => ESTIMATE_NAMES[e]).join(', ')}` : undefined
    );

    const lengthText = formatLength(profile.lengthM, units);
    const heights = elevationProfile(profile.path, units);
    return {
        kind: 'run',
        icon: 'run',
        title,
        ...(ref !== undefined && name !== undefined && !containsNumber(name, ref) && { ref }),
        subtitle: [difficulty ?? (use !== 'Run' ? use : undefined), lengthText].filter((part) => part !== undefined).join(' · '),
        category: difficulty !== undefined ? `${use} · ${difficulty}` : use,
        colors,
        keyFigures: [
            { label: 'Length', value: lengthText },
            { label: 'Vertical', value: formatElevation(profile.dropM, units) },
            { label: 'Ø / max gradient', value: `${percent(profile.meanGradient)} / ${percent(profile.maxGradient)} %` },
        ],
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
    /** Along the slope. */
    lengthM: number;
    /** Mean gradient (rise over run). */
    meanGradient: number;
    /** Of the steepest part. */
    maxGradient: number;
    /** Between the highest and the lowest point. */
    dropM: number;
    /** From top to bottom. */
    path: ProfilePoint[];
}

/** Length, elevations and gradients of a descent. */
function profileOf({ path, slopeLengthM, horizontalLengthM, climbAndDropM, topM, bottomM }: Descent): Profile {
    const meanGradient = horizontalLengthM > 0 ? climbAndDropM / horizontalLengthM : 0;
    let maxGradient = meanGradient;
    const along = [0];
    for (let i = 1; i < path.length; i++) {
        along.push(along[i - 1]! + Math.hypot(path[i]!.x - path[i - 1]!.x, path[i]!.z - path[i - 1]!.z));
    }
    // gradient over a window ahead of every point
    let j = 0;
    for (let i = 0; i < path.length; i++) {
        while (j < path.length - 1 && along[j]! - along[i]! < GRADIENT_WINDOW_M) j++;
        const run = along[j]! - along[i]!;
        if (run < GRADIENT_WINDOW_M / 2) break;
        maxGradient = Math.max(maxGradient, Math.abs(path[j]!.h - path[i]!.h) / run);
    }
    return { lengthM: slopeLengthM, meanGradient, maxGradient, dropM: topM - bottomM, path };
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
