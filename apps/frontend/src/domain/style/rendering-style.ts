import { BUILDING_CATEGORIES, type BuildingCategory } from '@/domain/map-data/building';
import { LABEL_CATEGORIES, type LabelCategory } from '@/domain/map-data/label-category';
import { LAND_COVER_COLOR_KINDS, type LandCoverStyle, type LandCoverSurfaceStyle, type RockThreshold } from '@/domain/map-data/land-cover';
import { ROAD_CLASSES, type RoadClass } from '@/domain/map-data/road';
import type { HexColor } from '@/domain/shared/color';
import shippedStyle from '../../../public/rendering-style.json';

/** The colours of the piste signs. */
export const DIFFICULTY_COLOR_NAMES = ['green', 'blue', 'red', 'black', 'orange'] as const;
export type DifficultyColor = (typeof DIFFICULTY_COLOR_NAMES)[number];

export interface RunColors {
    /** Downhill runs: the convention of the ski area gives every difficulty one of these (`difficultyColor`). */
    difficulty: Record<DifficultyColor, HexColor>;
    /** Other runs by OSM `piste:type`, checked in the order of the run's uses. */
    uses: Record<string, HexColor>;
    unknown: HexColor;
}

/** The runs layer (`runs`). */
export interface PisteStyle {
    /** Fill of runs mapped as areas and of the bands around line runs, 0–1. */
    areaOpacity: number;
    /** Borders of runs mapped as areas, 0–1. */
    outlineOpacity: number;
    /** Borders of runs mapped as areas, in CSS pixels. */
    outlineWidth: number;
    /** Centre lines of runs mapped as lines, 0–1; 0 = not drawn (e.g. only for debugging). */
    centerLineOpacity: number;
    /** Centre lines of runs mapped as lines, in CSS pixels. */
    centerLineWidth: number;
    /** Length of the dashes and gaps of runs through tunnels, in metres; drawn like the outlines. */
    tunnelDashM: number;
    /** Clear width of the round portals of run tunnels in metres; OpenStreetMap has none. */
    tunnelWidth: number;
    /** Width of the band around runs mapped as lines only, in metres; OSM has no reliable width for them. */
    estimatedWidth: number;
    /** Height of fills and lines above the terrain in metres. */
    offset: number;
    /** A line run with at least this fraction inside areas gets no band at all; the others get one outside the areas only. */
    coveredFraction: number;
    colors: RunColors;
}

export interface LiftStyle {
    color: HexColor;
    /** CSS pixels. */
    lineWidth: number;
    /** Height of aerial lift cables above the ground at the stations, in metres. */
    cableHeight: number;
    /** Minimum distance between an aerial lift cable and the ground, in metres; pylons are raised to keep it. */
    cableClearance: number;
    /** Height range of aerial lift pylons in metres; OSM has no pylon heights, they follow from `cableClearance`. */
    pylonMinHeight: number;
    pylonMaxHeight: number;
    /** Edge length of the square pylon masts and thickness of their crossbars, in metres. */
    pylonWidth: number;
    /** Distance between the two cables of an aerial lift, in metres; the crossbars are 10 % longer. */
    cableSpacing: number;
    /** Height of surface lifts above the ground in metres; keeps them from disappearing in the terrain. */
    surfaceOffset: number;
    /** Length of the dashes and gaps of surface lifts through tunnels, in metres. */
    tunnelDashM: number;
    /** Seats of chairlifts, and gondolas and cable cars. */
    chairColor: HexColor;
    cabinColor: HexColor;
    /** Chairs and cabins are shown up to this distance from the camera, in metres; 0 = none. */
    vehicleDistance: number;
    /** Whether they move along the cables; else they stand still, which needs no frames at rest. */
    vehiclesMove: boolean;
}

export interface TerrainStyle {
    /** Elevation scale factor (1 = true proportions). */
    verticalExaggeration: number;
    /** Colours of the slope-angle texture, ascending by lower bound; the first class starts at 0°. */
    slopeColors: readonly SlopeClass[];
    /** Blend linearly between the slope colours instead of hard class boundaries. */
    slopeGradient: boolean;
    /** Edges whose two faces meet at this angle or more are shaded sharp (ridges); 0 = flat, 180 = smooth everywhere. */
    creaseAngleDegrees: number;
    /**
     * Low-poly surface (ADR-0023): largest vertical error in metres of the simplified mesh against the elevation grid;
     * 0 renders the full grid.
     */
    maxErrorM: number;
    /** The same on steep faces, so that rock gets small facets and snow large ones (ADR-0052); no effect above `maxErrorM`. */
    steepErrorM: number;
    /** How much the facets of gentle ground are shaded like the slope they lie in; 0 = each on its own (ADR-0052). */
    calmShare: number;
    /** Compass direction the sun shines from: 0 = north, 90 = east, 180 = south, 270 = west (ADR-0040). */
    sunAzimuthDegrees: number;
    /** How dark the cast shadows of the relief are: share of the sunlight they take away; 0 = none (ADR-0040). */
    shadowStrength: number;
    /** How much the sky light fades in valleys and gullies (ambient occlusion); 0 = none (ADR-0040). */
    occlusionStrength: number;
}

export interface SlopeClass {
    /** Lower bound in degrees (inclusive). */
    minDegrees: number;
    color: HexColor;
}

export interface BuildingStyle {
    /** Height of one storey in metres, for buildings mapped with `building:levels` but without `height`. */
    levelHeight: number;
    /** Size of lift stations mapped as a point only, in metres; `length` runs along the lift. */
    liftStation: { length: number; width: number; height: number };
    /** Share of the colour that snow replaces on upward faces, 0 = no snow (winter look). */
    snowCover: number;
    colors: Record<BuildingCategory, HexColor>;
    /** Height in metres of buildings mapped without height or levels. */
    defaultHeights: Record<BuildingCategory, number>;
}

export const FOREST_COLOR_KEYS = ['canopy'] as const;

/** Forests as a low-poly canopy (FR-FEAT-005); sizes in true metres. */
export interface ForestStyle {
    /** Resolution at which the forest areas and clearings are rasterised; coarser for large regions. */
    cellSize: number;
    /** Typical size of the canopy facets. */
    facetSize: number;
    /** Mean height of the canopy above the ground. */
    canopyHeight: number;
    /** Random height deviation of the canopy points as a fraction of `canopyHeight`, 0–1. */
    heightVariation: number;
    /** Width of the aisle cut into forests along lifts. */
    liftClearingWidth: number;
    /** Free space around buildings in forests. */
    buildingClearing: number;
    /** Free strip on both sides of roads and rivers in forests. */
    wayClearing: number;
    /** Forest stands on ground up to this slope only; steeper faces show the ground. 90 = everywhere. */
    maxSlopeDegrees: number;
    /** Canopy patches smaller than this (after the clearings) are left out; they would look like single pillars. */
    minPatchAreaM2: number;
    /** Share of the colour that snow replaces on upward faces, 0 = no snow (winter look). */
    snowCover: number;
    colors: Record<(typeof FOREST_COLOR_KEYS)[number], HexColor>;
}

export const TREE_COLOR_KEYS = ['needleleaved', 'broadleaved', 'trunk'] as const;

/** Single trees and tree rows from OSM (FR-FEAT-010); sizes in true metres. */
export interface TreeStyle {
    /** Height of conifers and of trees with unknown leaf type mapped without `height`. */
    needleleavedHeight: number;
    /** Height of broadleaved trees mapped without `height`. */
    broadleavedHeight: number;
    /** Random height deviation of trees without `height` as a fraction of the default height, 0–1. */
    heightVariation: number;
    /** Distance between the trees of a tree row. */
    rowSpacing: number;
    colors: Record<(typeof TREE_COLOR_KEYS)[number], HexColor>;
}

/** Avalanche barriers from OSM (FR-FEAT-011), drawn as walls; sizes in true metres. */
export interface AvalancheBarrierStyle {
    /** Height of the wall above the ground. */
    height: number;
    /** Thickness of the wall. */
    thickness: number;
    color: HexColor;
}

/** Dam walls from OSM (FR-FEAT-025); sizes in true metres. */
export interface DamStyle {
    /** Width of the level crown. */
    crownWidth: number;
    /** Length of the straight pieces a wall is drawn in; longer ones give fewer, larger facets. */
    pieceLength: number;
    /** Lower dams are left to the terrain. */
    minHeight: number;
    /** Snow on the crown, 0–1. */
    snowCover: number;
    color: HexColor;
}

/** Boulders in rock and scree areas (FR-FEAT-012); sizes in true metres. */
export interface RockStyle {
    /** Grid spacing of the boulders in bare-rock areas; one boulder per cell. */
    rockSpacing: number;
    /** Grid spacing of the boulders in scree areas. */
    screeSpacing: number;
    /** Mean boulder diameter in bare-rock areas. */
    rockSize: number;
    /** Mean boulder diameter in scree areas. */
    screeSize: number;
    /** Random size deviation of the boulders as a fraction of the mean, 0–1. */
    sizeVariation: number;
    /** Upper limit of boulders in the region; a stable random selection is kept above it. */
    maxBoulders: number;
    /** Share of the colour that snow replaces on upward faces, 0 = no snow (winter look). */
    snowCover: number;
    color: HexColor;
}

/** Sculpted rock faces along cliffs (FR-FEAT-012), in darker rock colours of the ground (`landCover`); sizes in true metres. */
export interface CliffStyle {
    /** Mean distance between the edges of ribs and chimneys; more where the terrain grid is coarser. */
    ribWidth: number;
    /** Largest horizontal reach of a face from its crest down. */
    maxReach: number;
    /** How far the ribs of the highest faces stand out. */
    maxDepth: number;
    /** Largest error of the low-poly terrain along the cliffs. */
    groundErrorM: number;
    /** Snow on the crests and ledges, 0–1. */
    snowCover: number;
    /** Brightness of the rock compared with that of the ground, so that cliffs stand out from it; 1 = the same. */
    brightness: number;
}

/**
 * Small objects are hidden beyond a distance from the camera where they would be only a few pixels; they are grouped
 * into square tiles for this. Boulders, trees and buildings stay visible for a distance per metre of their size
 * (largest extent), avalanche barriers – long but low – and lift pylons – high but thin – for a fixed distance. Sizes in true metres.
 */
export interface SmallObjectStyle {
    /** Edge of the tiles (pylons have larger ones); an object belongs to the tile of its centre. */
    tileSize: number;
    boulderDistancePerMetre: number;
    treeDistancePerMetre: number;
    buildingDistancePerMetre: number;
    avalancheBarrierDistance: number;
    pylonDistance: number;
}

/** Lakes and other water areas and rivers (the `water` layer, ADR-0025). */
export interface WaterStyle {
    lakeColor: HexColor;
    riverColor: HexColor;
    /** Width of the river bands in metres. */
    riverWidth: number;
    /** How far the ground is lowered under rivers and water areas, in metres; 0 = not at all (ADR-0049). */
    channelDepth: number;
    /** Height above the terrain in metres; below the runs' offset, so runs crossing water lie above it. */
    offset: number;
}

/** Main roads (the `roads` layer, FR-FEAT-014). */
export interface RoadStyle {
    color: HexColor;
    /** Band width per road class in metres. */
    widths: Record<RoadClass, number>;
    /** Height above the terrain in metres; above the water, below the runs. */
    offset: number;
    /** Shorter tunnels and galleries are not drawn (runs: no portals), in metres. */
    minTunnelLength: number;
    /** Length of the dashes and gaps above tunnels, in metres. */
    tunnelDashM: number;
    /** Width of the dashed lines above tunnels in CSS pixels. */
    tunnelLineWidth: number;
    /** The dashed lines are hidden while the camera is farther than this from its target, in metres. */
    tunnelMaxViewDistance: number;
    /** Bridges that nowhere rise this far above the terrain are drawn as roads on it, in metres. */
    minBridgeHeight: number;
    /** Tunnel portals (of runs, too), galleries and bridges. */
    structureColor: HexColor;
    /** Snow on their upward faces, 0–1. */
    structureSnowCover: number;
}

/** Streams (the `streams` layer, ADR-0025). */
export interface StreamStyle {
    color: HexColor;
    /** Width of the stream lines in CSS pixels, independent of the zoom. */
    width: number;
    /** 0–1, so the many small streams do not stand out. */
    opacity: number;
    /** Hidden while the camera is farther than this from its target, in metres (zoomed out to an overview). */
    maxViewDistance: number;
    /** Height above the terrain in metres. */
    offset: number;
}

/** Pins of bus stops, train stations and parking lots (the `transport` layer, FR-FEAT-008). */
export interface TransportStyle {
    /** Background of the pins of bus stops, and the colour of the bus lines highlighted from them. */
    publicTransportColor: HexColor;
    /** Background of the pins of train stations, a shade apart from the bus stops'. */
    stationColor: HexColor;
    /** Background of the pins of parking lots. */
    parkingColor: HexColor;
}

/** Pins of ski shops, ski rentals and ski schools (the `ski-services` layer, FR-FEAT-008). */
export interface SkiServiceStyle {
    /** Background of their pins. */
    color: HexColor;
}

/** Pins of doctors, pharmacies, defibrillators, first aid and mountain rescue (the `medical` layer, FR-FEAT-008). */
export interface MedicalStyle {
    /** Background of their pins. */
    color: HexColor;
}

/** Flags naming peaks and places (the `labels` layer, ADR-0026). */
export interface LabelStyle {
    /** Peaks get a flag only in this top fraction (0–1) of the terrain's elevation range. */
    peakTopFraction: number;
    /** A peak gets a flag only if no higher named peak lies within this distance, in metres. */
    peakDominance: number;
    /** The pole is this many times as high as its panel … */
    poleHeightFactor: number;
    /** … but at least this high, in rem. */
    minPoleHeight: number;
    /** Flags up to this distance from the camera have their full size, farther ones shrink, in metres. */
    fullSizeDistance: number;
    /** Smallest scale (0–1) of a far flag. */
    minScale: number;
    /** Flags of hovered and selected features and the stops of a shown bus line are not shown farther from the camera, in metres. */
    maxDistance: number;
    /** Flags and pins of each label category farther from the camera are not shown, in metres (FR-FEAT-008, FR-FEAT-019). */
    categoryMaxDistances: Record<LabelCategory, number>;
}

/**
 * Tunable rendering parameters (see `specs/06-rendering.md`, "Rendering Style"): one section per map layer, plus the
 * terrain, its land-cover texture and the small-object distances.
 */
export interface RenderingStyle {
    terrain: TerrainStyle;
    runs: PisteStyle;
    lifts: LiftStyle;
    water: WaterStyle;
    roads: RoadStyle;
    streams: StreamStyle;
    labels: LabelStyle;
    transport: TransportStyle;
    skiServices: SkiServiceStyle;
    medical: MedicalStyle;
    buildings: BuildingStyle;
    landCover: LandCoverStyle;
    forest: ForestStyle;
    trees: TreeStyle;
    avalancheBarriers: AvalancheBarrierStyle;
    dams: DamStyle;
    rocks: RockStyle;
    cliffs: CliffStyle;
    smallObjects: SmallObjectStyle;
}

/** What colours the surface: the land cover of the style with its sun. */
export const landCoverSurfaceStyle = ({ landCover, terrain }: Pick<RenderingStyle, 'landCover' | 'terrain'>): LandCoverSurfaceStyle => ({
    ...landCover,
    sunAzimuthDegrees: terrain.sunAzimuthDegrees,
});

/** Changes to the default style; colour tables are merged per key. */
export interface RenderingStyleOverrides {
    terrain?: Partial<TerrainStyle>;
    runs?: Partial<Omit<PisteStyle, 'colors'>> & {
        colors?: Partial<Omit<RunColors, 'difficulty'>> & { difficulty?: Partial<RunColors['difficulty']> };
    };
    lifts?: Partial<LiftStyle>;
    water?: Partial<WaterStyle>;
    roads?: Partial<Omit<RoadStyle, 'widths'>> & { widths?: Partial<RoadStyle['widths']> };
    streams?: Partial<StreamStyle>;
    labels?: Partial<Omit<LabelStyle, 'categoryMaxDistances'>> & { categoryMaxDistances?: Partial<LabelStyle['categoryMaxDistances']> };
    transport?: Partial<TransportStyle>;
    skiServices?: Partial<SkiServiceStyle>;
    medical?: Partial<MedicalStyle>;
    buildings?: Partial<Pick<BuildingStyle, 'levelHeight'>> & {
        liftStation?: Partial<BuildingStyle['liftStation']>;
        colors?: Partial<BuildingStyle['colors']>;
        defaultHeights?: Partial<BuildingStyle['defaultHeights']>;
    };
    landCover?: Partial<Omit<LandCoverStyle, 'colors'>> & { colors?: Partial<LandCoverStyle['colors']> };
    forest?: Partial<Omit<ForestStyle, 'colors'>> & { colors?: Partial<ForestStyle['colors']> };
    trees?: Partial<Omit<TreeStyle, 'colors'>> & { colors?: Partial<TreeStyle['colors']> };
    avalancheBarriers?: Partial<AvalancheBarrierStyle>;
    dams?: Partial<DamStyle>;
    rocks?: Partial<RockStyle>;
    cliffs?: Partial<CliffStyle>;
    smallObjects?: Partial<SmallObjectStyle>;
}

type Check = (value: number) => boolean;
const fraction: Check = (v) => v >= 0 && v <= 1;
const positive: Check = (v) => v > 0;
const nonNegative: Check = (v) => v >= 0;
const angle: Check = (v) => v >= 0 && v <= 90;
const halfTurn: Check = (v) => v >= 0 && v <= 180;
const fullTurn: Check = (v) => v >= 0 && v <= 360;
const RANGE: ReadonlyMap<Check, string> = new Map([
    [fullTurn, 'an angle between 0 and 360'],
    [halfTurn, 'an angle between 0 and 180'],
    [angle, 'an angle between 0 and 90'],
    [fraction, 'a number between 0 and 1'],
    [positive, 'a number greater than 0'],
    [nonNegative, 'a number ≥ 0'],
]);

const TERRAIN_NUMBERS = {
    verticalExaggeration: positive,
    creaseAngleDegrees: halfTurn,
    maxErrorM: nonNegative,
    steepErrorM: positive,
    calmShare: fraction,
    sunAzimuthDegrees: fullTurn,
    shadowStrength: fraction,
    occlusionStrength: fraction,
} satisfies Record<Exclude<keyof TerrainStyle, 'slopeColors' | 'slopeGradient'>, Check>;
const PISTE_NUMBERS = {
    areaOpacity: fraction,
    outlineOpacity: fraction,
    outlineWidth: positive,
    centerLineOpacity: fraction,
    centerLineWidth: positive,
    tunnelDashM: positive,
    tunnelWidth: positive,
    estimatedWidth: nonNegative,
    offset: nonNegative,
    coveredFraction: fraction,
} satisfies Record<Exclude<keyof PisteStyle, 'colors'>, Check>;
const LIFT_COLORS = ['color', 'chairColor', 'cabinColor'] as const;
const LIFT_NUMBERS = {
    lineWidth: positive,
    cableHeight: nonNegative,
    cableClearance: nonNegative,
    pylonMinHeight: positive,
    pylonMaxHeight: positive,
    pylonWidth: positive,
    cableSpacing: positive,
    surfaceOffset: nonNegative,
    tunnelDashM: positive,
    vehicleDistance: nonNegative,
} satisfies Record<Exclude<keyof LiftStyle, (typeof LIFT_COLORS)[number] | 'vehiclesMove'>, Check>;
const WATER_NUMBERS = { riverWidth: positive, channelDepth: nonNegative, offset: nonNegative } satisfies Record<
    Exclude<keyof WaterStyle, 'lakeColor' | 'riverColor'>,
    Check
>;
const WATER_KEYS = [...Object.keys(WATER_NUMBERS), 'lakeColor', 'riverColor'];
const STREAM_NUMBERS = {
    width: positive,
    opacity: fraction,
    maxViewDistance: positive,
    offset: nonNegative,
} satisfies Record<Exclude<keyof StreamStyle, 'color'>, Check>;
const STREAM_KEYS = [...Object.keys(STREAM_NUMBERS), 'color'];
const TRANSPORT_KEYS = ['publicTransportColor', 'stationColor', 'parkingColor'] satisfies (keyof TransportStyle)[];
const SKI_SERVICE_KEYS = ['color'] satisfies (keyof SkiServiceStyle)[];
const MEDICAL_KEYS = ['color'] satisfies (keyof MedicalStyle)[];
const LABEL_NUMBERS = {
    peakTopFraction: fraction,
    peakDominance: nonNegative,
    poleHeightFactor: nonNegative,
    minPoleHeight: nonNegative,
    fullSizeDistance: positive,
    minScale: fraction,
    maxDistance: positive,
} satisfies Record<Exclude<keyof LabelStyle, 'categoryMaxDistances'>, Check>;
const LABEL_KEYS = [...Object.keys(LABEL_NUMBERS), 'categoryMaxDistances'];
const LABEL_DISTANCES = Object.fromEntries(LABEL_CATEGORIES.map((category) => [category, positive])) as Record<LabelCategory, Check>;
const ROAD_NUMBERS = {
    offset: nonNegative,
    minTunnelLength: nonNegative,
    minBridgeHeight: nonNegative,
    tunnelDashM: positive,
    tunnelLineWidth: positive,
    tunnelMaxViewDistance: positive,
    structureSnowCover: fraction,
} satisfies Record<Exclude<keyof RoadStyle, 'color' | 'structureColor' | 'widths'>, Check>;
const ROAD_KEYS = [...Object.keys(ROAD_NUMBERS), 'color', 'structureColor', 'widths'];
const ROAD_WIDTHS = Object.fromEntries(ROAD_CLASSES.map((roadClass) => [roadClass, positive])) as Record<RoadClass, Check>;
const BUILDING_NUMBERS = { levelHeight: positive, snowCover: fraction } satisfies Record<
    Exclude<keyof BuildingStyle, 'liftStation' | 'colors' | 'defaultHeights'>,
    Check
>;
const LIFT_STATION_NUMBERS = { length: positive, width: positive, height: positive } satisfies Record<
    keyof BuildingStyle['liftStation'],
    Check
>;
const BUILDING_HEIGHTS = Object.fromEntries(BUILDING_CATEGORIES.map((category) => [category, positive])) as Record<BuildingCategory, Check>;
const BUILDING_KEYS = [...Object.keys(BUILDING_NUMBERS), 'liftStation', 'colors', 'defaultHeights'];
const GROUND_COLOR_KEYS = ['background', 'valley', 'snowShade', 'groundRock', 'groundRockDark', 'groundRockWarm', 'groundTurf'] as const;
const LAND_COVER_NUMBERS = {
    metresPerPixel: positive,
    ridgeBonusDegrees: angle,
} satisfies Record<Exclude<keyof LandCoverStyle, (typeof GROUND_COLOR_KEYS)[number] | 'rockThresholds' | 'colors'>, Check>;
const LAND_COVER_KEYS = [...Object.keys(LAND_COVER_NUMBERS), ...GROUND_COLOR_KEYS, 'rockThresholds', 'colors'];
const ROCK_THRESHOLD_NUMBERS = { rockAboveDegrees: angle } satisfies Record<Exclude<keyof RockThreshold, 'fromM'>, Check>;
const FOREST_NUMBERS = {
    cellSize: positive,
    facetSize: positive,
    canopyHeight: positive,
    heightVariation: fraction,
    liftClearingWidth: nonNegative,
    buildingClearing: nonNegative,
    wayClearing: nonNegative,
    maxSlopeDegrees: angle,
    minPatchAreaM2: nonNegative,
    snowCover: fraction,
} satisfies Record<Exclude<keyof ForestStyle, 'colors'>, Check>;
const FOREST_KEYS = [...Object.keys(FOREST_NUMBERS), 'colors'];
const TREE_NUMBERS = {
    needleleavedHeight: positive,
    broadleavedHeight: positive,
    heightVariation: fraction,
    rowSpacing: positive,
} satisfies Record<Exclude<keyof TreeStyle, 'colors'>, Check>;
const TREE_KEYS = [...Object.keys(TREE_NUMBERS), 'colors'];
const AVALANCHE_BARRIER_NUMBERS = { height: positive, thickness: positive } satisfies Record<
    Exclude<keyof AvalancheBarrierStyle, 'color'>,
    Check
>;
const AVALANCHE_BARRIER_KEYS = [...Object.keys(AVALANCHE_BARRIER_NUMBERS), 'color'];
const DAM_NUMBERS = { crownWidth: positive, pieceLength: positive, minHeight: positive, snowCover: fraction } satisfies Record<
    Exclude<keyof DamStyle, 'color'>,
    Check
>;
const DAM_KEYS = [...Object.keys(DAM_NUMBERS), 'color'];
const ROCK_NUMBERS = {
    rockSpacing: positive,
    screeSpacing: positive,
    rockSize: positive,
    screeSize: positive,
    sizeVariation: fraction,
    maxBoulders: nonNegative,
    snowCover: fraction,
} satisfies Record<Exclude<keyof RockStyle, 'color'>, Check>;
const ROCK_KEYS = [...Object.keys(ROCK_NUMBERS), 'color'];
const CLIFF_NUMBERS = {
    ribWidth: positive,
    maxReach: positive,
    maxDepth: positive,
    groundErrorM: positive,
    snowCover: fraction,
    brightness: positive,
} satisfies Record<keyof CliffStyle, Check>;
const CLIFF_KEYS = Object.keys(CLIFF_NUMBERS);
const SMALL_OBJECT_NUMBERS = {
    tileSize: positive,
    boulderDistancePerMetre: positive,
    treeDistancePerMetre: positive,
    buildingDistancePerMetre: positive,
    avalancheBarrierDistance: positive,
    pylonDistance: positive,
} satisfies Record<keyof SmallObjectStyle, Check>;

/** Validates a rendering style document (all keys optional); unknown keys are rejected to catch typos. */
export function parseRenderingStyle(json: unknown): RenderingStyleOverrides {
    const root = section(json, '', [
        'terrain',
        'runs',
        'lifts',
        'water',
        'roads',
        'streams',
        'labels',
        'transport',
        'skiServices',
        'medical',
        'buildings',
        'landCover',
        'forest',
        'trees',
        'avalancheBarriers',
        'dams',
        'rocks',
        'cliffs',
        'smallObjects',
    ]);
    const overrides: RenderingStyleOverrides = {};
    if (root.terrain !== undefined) {
        const terrain = section(root.terrain, 'terrain', [...Object.keys(TERRAIN_NUMBERS), 'slopeColors', 'slopeGradient']);
        if (terrain.slopeGradient !== undefined && typeof terrain.slopeGradient !== 'boolean') {
            throw new Error('terrain.slopeGradient must be true or false');
        }
        overrides.terrain = {
            ...numbers(terrain, 'terrain', TERRAIN_NUMBERS),
            ...(terrain.slopeColors !== undefined && { slopeColors: slopeClasses(terrain.slopeColors, 'terrain.slopeColors') }),
            ...(terrain.slopeGradient !== undefined && { slopeGradient: terrain.slopeGradient }),
        };
    }
    if (root.runs !== undefined) {
        const runs = section(root.runs, 'runs', [...Object.keys(PISTE_NUMBERS), 'colors']);
        overrides.runs = numbers(runs, 'runs', PISTE_NUMBERS);
        if (runs.colors !== undefined) {
            const colors = section(runs.colors, 'runs.colors', ['difficulty', 'uses', 'unknown']);
            if (colors.difficulty !== undefined) section(colors.difficulty, 'runs.colors.difficulty', DIFFICULTY_COLOR_NAMES);
            overrides.runs.colors = {
                ...(colors.difficulty !== undefined && { difficulty: colorTable(colors.difficulty, 'runs.colors.difficulty') }),
                ...(colors.uses !== undefined && { uses: colorTable(colors.uses, 'runs.colors.uses') }),
                ...(colors.unknown !== undefined && { unknown: color(colors.unknown, 'runs.colors.unknown') }),
            };
        }
    }
    if (root.water !== undefined) {
        const water = section(root.water, 'water', WATER_KEYS);
        overrides.water = {
            ...numbers(water, 'water', WATER_NUMBERS),
            ...(water.lakeColor !== undefined && { lakeColor: color(water.lakeColor, 'water.lakeColor') }),
            ...(water.riverColor !== undefined && { riverColor: color(water.riverColor, 'water.riverColor') }),
        };
    }
    if (root.roads !== undefined) {
        const roads = section(root.roads, 'roads', ROAD_KEYS);
        overrides.roads = {
            ...numbers(roads, 'roads', ROAD_NUMBERS),
            ...(roads.color !== undefined && { color: color(roads.color, 'roads.color') }),
            ...(roads.structureColor !== undefined && { structureColor: color(roads.structureColor, 'roads.structureColor') }),
        };
        if (roads.widths !== undefined) {
            const widths = section(roads.widths, 'roads.widths', ROAD_CLASSES);
            overrides.roads.widths = numbers(widths, 'roads.widths', ROAD_WIDTHS);
        }
    }
    if (root.streams !== undefined) {
        const streams = section(root.streams, 'streams', STREAM_KEYS);
        overrides.streams = {
            ...numbers(streams, 'streams', STREAM_NUMBERS),
            ...(streams.color !== undefined && { color: color(streams.color, 'streams.color') }),
        };
    }
    if (root.labels !== undefined) {
        const labels = section(root.labels, 'labels', LABEL_KEYS);
        overrides.labels = numbers(labels, 'labels', LABEL_NUMBERS);
        if (labels.categoryMaxDistances !== undefined) {
            const path = 'labels.categoryMaxDistances';
            overrides.labels.categoryMaxDistances = numbers(
                section(labels.categoryMaxDistances, path, LABEL_CATEGORIES),
                path,
                LABEL_DISTANCES
            );
        }
    }
    if (root.transport !== undefined) {
        const transport = section(root.transport, 'transport', TRANSPORT_KEYS);
        overrides.transport = {
            ...(transport.publicTransportColor !== undefined && {
                publicTransportColor: color(transport.publicTransportColor, 'transport.publicTransportColor'),
            }),
            ...(transport.stationColor !== undefined && { stationColor: color(transport.stationColor, 'transport.stationColor') }),
            ...(transport.parkingColor !== undefined && { parkingColor: color(transport.parkingColor, 'transport.parkingColor') }),
        };
    }
    if (root.skiServices !== undefined) {
        const skiServices = section(root.skiServices, 'skiServices', SKI_SERVICE_KEYS);
        overrides.skiServices = {
            ...(skiServices.color !== undefined && { color: color(skiServices.color, 'skiServices.color') }),
        };
    }
    if (root.medical !== undefined) {
        const medical = section(root.medical, 'medical', MEDICAL_KEYS);
        overrides.medical = {
            ...(medical.color !== undefined && { color: color(medical.color, 'medical.color') }),
        };
    }
    if (root.lifts !== undefined) {
        const lifts = section(root.lifts, 'lifts', [...Object.keys(LIFT_NUMBERS), ...LIFT_COLORS, 'vehiclesMove']);
        if (lifts.vehiclesMove !== undefined && typeof lifts.vehiclesMove !== 'boolean') {
            throw new Error('lifts.vehiclesMove must be true or false');
        }
        overrides.lifts = {
            ...numbers(lifts, 'lifts', LIFT_NUMBERS),
            ...(lifts.color !== undefined && { color: color(lifts.color, 'lifts.color') }),
            ...(lifts.chairColor !== undefined && { chairColor: color(lifts.chairColor, 'lifts.chairColor') }),
            ...(lifts.cabinColor !== undefined && { cabinColor: color(lifts.cabinColor, 'lifts.cabinColor') }),
            ...(lifts.vehiclesMove !== undefined && { vehiclesMove: lifts.vehiclesMove }),
        };
    }
    if (root.buildings !== undefined) {
        const buildings = section(root.buildings, 'buildings', BUILDING_KEYS);
        overrides.buildings = numbers(buildings, 'buildings', BUILDING_NUMBERS);
        if (buildings.liftStation !== undefined) {
            const station = section(buildings.liftStation, 'buildings.liftStation', Object.keys(LIFT_STATION_NUMBERS));
            overrides.buildings.liftStation = numbers(station, 'buildings.liftStation', LIFT_STATION_NUMBERS);
        }
        if (buildings.colors !== undefined) {
            section(buildings.colors, 'buildings.colors', BUILDING_CATEGORIES);
            overrides.buildings.colors = colorTable(buildings.colors, 'buildings.colors');
        }
        if (buildings.defaultHeights !== undefined) {
            const heights = section(buildings.defaultHeights, 'buildings.defaultHeights', BUILDING_CATEGORIES);
            overrides.buildings.defaultHeights = numbers(heights, 'buildings.defaultHeights', BUILDING_HEIGHTS);
        }
    }
    if (root.landCover !== undefined) {
        const landCover = section(root.landCover, 'landCover', LAND_COVER_KEYS);
        overrides.landCover = {
            ...numbers(landCover, 'landCover', LAND_COVER_NUMBERS),
            ...groundColors(landCover),
            ...(landCover.rockThresholds !== undefined && {
                rockThresholds: rockThresholds(landCover.rockThresholds, 'landCover.rockThresholds'),
            }),
        };
        if (landCover.colors !== undefined) {
            section(landCover.colors, 'landCover.colors', LAND_COVER_COLOR_KINDS);
            overrides.landCover.colors = colorTable(landCover.colors, 'landCover.colors');
        }
    }
    if (root.forest !== undefined) {
        const forest = section(root.forest, 'forest', FOREST_KEYS);
        overrides.forest = numbers(forest, 'forest', FOREST_NUMBERS);
        if (forest.colors !== undefined) {
            section(forest.colors, 'forest.colors', FOREST_COLOR_KEYS);
            overrides.forest.colors = colorTable(forest.colors, 'forest.colors');
        }
    }
    if (root.trees !== undefined) {
        const trees = section(root.trees, 'trees', TREE_KEYS);
        overrides.trees = numbers(trees, 'trees', TREE_NUMBERS);
        if (trees.colors !== undefined) {
            section(trees.colors, 'trees.colors', TREE_COLOR_KEYS);
            overrides.trees.colors = colorTable(trees.colors, 'trees.colors');
        }
    }
    if (root.avalancheBarriers !== undefined) {
        const barriers = section(root.avalancheBarriers, 'avalancheBarriers', AVALANCHE_BARRIER_KEYS);
        overrides.avalancheBarriers = {
            ...numbers(barriers, 'avalancheBarriers', AVALANCHE_BARRIER_NUMBERS),
            ...(barriers.color !== undefined && { color: color(barriers.color, 'avalancheBarriers.color') }),
        };
    }
    if (root.dams !== undefined) {
        const dams = section(root.dams, 'dams', DAM_KEYS);
        overrides.dams = {
            ...numbers(dams, 'dams', DAM_NUMBERS),
            ...(dams.color !== undefined && { color: color(dams.color, 'dams.color') }),
        };
    }
    if (root.rocks !== undefined) {
        const rocks = section(root.rocks, 'rocks', ROCK_KEYS);
        overrides.rocks = {
            ...numbers(rocks, 'rocks', ROCK_NUMBERS),
            ...(rocks.color !== undefined && { color: color(rocks.color, 'rocks.color') }),
        };
    }
    if (root.cliffs !== undefined) {
        const cliffs = section(root.cliffs, 'cliffs', CLIFF_KEYS);
        overrides.cliffs = numbers(cliffs, 'cliffs', CLIFF_NUMBERS);
    }
    if (root.smallObjects !== undefined) {
        const smallObjects = section(root.smallObjects, 'smallObjects', Object.keys(SMALL_OBJECT_NUMBERS));
        overrides.smallObjects = numbers(smallObjects, 'smallObjects', SMALL_OBJECT_NUMBERS);
    }
    return overrides;
}

/** A complete style from a document that sets every key; used for the shipped defaults. */
export function completeRenderingStyle(overrides: RenderingStyleOverrides): RenderingStyle {
    const missing = [
        ...missingKeys('terrain', overrides.terrain, [...Object.keys(TERRAIN_NUMBERS), 'slopeColors', 'slopeGradient']),
        ...missingKeys('runs', overrides.runs, Object.keys(PISTE_NUMBERS)),
        ...missingKeys('runs.colors', overrides.runs?.colors, ['difficulty', 'uses', 'unknown']),
        ...missingKeys('runs.colors.difficulty', overrides.runs?.colors?.difficulty, DIFFICULTY_COLOR_NAMES),
        ...missingKeys('lifts', overrides.lifts, [...Object.keys(LIFT_NUMBERS), ...LIFT_COLORS, 'vehiclesMove']),
        ...missingKeys('water', overrides.water, WATER_KEYS),
        ...missingKeys('roads', overrides.roads, ROAD_KEYS),
        ...missingKeys('roads.widths', overrides.roads?.widths, ROAD_CLASSES),
        ...missingKeys('streams', overrides.streams, STREAM_KEYS),
        ...missingKeys('labels', overrides.labels, LABEL_KEYS),
        ...missingKeys('labels.categoryMaxDistances', overrides.labels?.categoryMaxDistances, LABEL_CATEGORIES),
        ...missingKeys('transport', overrides.transport, TRANSPORT_KEYS),
        ...missingKeys('skiServices', overrides.skiServices, SKI_SERVICE_KEYS),
        ...missingKeys('medical', overrides.medical, MEDICAL_KEYS),
        ...missingKeys('buildings', overrides.buildings, BUILDING_KEYS),
        ...missingKeys('buildings.liftStation', overrides.buildings?.liftStation, Object.keys(LIFT_STATION_NUMBERS)),
        ...missingKeys('buildings.colors', overrides.buildings?.colors, BUILDING_CATEGORIES),
        ...missingKeys('buildings.defaultHeights', overrides.buildings?.defaultHeights, BUILDING_CATEGORIES),
        ...missingKeys('landCover', overrides.landCover, LAND_COVER_KEYS),
        ...missingKeys('landCover.colors', overrides.landCover?.colors, LAND_COVER_COLOR_KINDS),
        ...missingKeys('forest', overrides.forest, FOREST_KEYS),
        ...missingKeys('forest.colors', overrides.forest?.colors, FOREST_COLOR_KEYS),
        ...missingKeys('trees', overrides.trees, TREE_KEYS),
        ...missingKeys('trees.colors', overrides.trees?.colors, TREE_COLOR_KEYS),
        ...missingKeys('avalancheBarriers', overrides.avalancheBarriers, AVALANCHE_BARRIER_KEYS),
        ...missingKeys('dams', overrides.dams, DAM_KEYS),
        ...missingKeys('rocks', overrides.rocks, ROCK_KEYS),
        ...missingKeys('cliffs', overrides.cliffs, CLIFF_KEYS),
        ...missingKeys('smallObjects', overrides.smallObjects, Object.keys(SMALL_OBJECT_NUMBERS)),
    ];
    if (missing.length > 0) throw new Error(`Rendering style is incomplete, missing ${missing.join(', ')}`);
    return overrides as RenderingStyle;
}

/** Defaults: `public/rendering-style.json` as shipped, bundled into the code. */
export const DEFAULT_RENDERING_STYLE: RenderingStyle = completeRenderingStyle(parseRenderingStyle(shippedStyle));

export function resolveRenderingStyle(overrides: RenderingStyleOverrides, base: RenderingStyle = DEFAULT_RENDERING_STYLE): RenderingStyle {
    const { colors, ...runs } = overrides.runs ?? {};
    const { liftStation, colors: buildingColors, defaultHeights, ...buildings } = overrides.buildings ?? {};
    const { colors: landCoverColors, ...landCover } = overrides.landCover ?? {};
    const { colors: forestColors, ...forest } = overrides.forest ?? {};
    const { colors: treeColors, ...trees } = overrides.trees ?? {};
    const { categoryMaxDistances, ...labels } = overrides.labels ?? {};
    const { widths: roadWidths, ...roads } = overrides.roads ?? {};
    return {
        terrain: { ...base.terrain, ...overrides.terrain },
        runs: {
            ...base.runs,
            ...runs,
            colors: {
                difficulty: { ...base.runs.colors.difficulty, ...colors?.difficulty },
                uses: { ...base.runs.colors.uses, ...colors?.uses },
                unknown: colors?.unknown ?? base.runs.colors.unknown,
            },
        },
        lifts: { ...base.lifts, ...overrides.lifts },
        water: { ...base.water, ...overrides.water },
        roads: { ...base.roads, ...roads, widths: { ...base.roads.widths, ...roadWidths } },
        streams: { ...base.streams, ...overrides.streams },
        labels: { ...base.labels, ...labels, categoryMaxDistances: { ...base.labels.categoryMaxDistances, ...categoryMaxDistances } },
        transport: { ...base.transport, ...overrides.transport },
        skiServices: { ...base.skiServices, ...overrides.skiServices },
        medical: { ...base.medical, ...overrides.medical },
        buildings: {
            ...base.buildings,
            ...buildings,
            liftStation: { ...base.buildings.liftStation, ...liftStation },
            colors: { ...base.buildings.colors, ...buildingColors },
            defaultHeights: { ...base.buildings.defaultHeights, ...defaultHeights },
        },
        landCover: {
            ...base.landCover,
            ...landCover,
            colors: { ...base.landCover.colors, ...landCoverColors },
        },
        forest: { ...base.forest, ...forest, colors: { ...base.forest.colors, ...forestColors } },
        trees: { ...base.trees, ...trees, colors: { ...base.trees.colors, ...treeColors } },
        avalancheBarriers: { ...base.avalancheBarriers, ...overrides.avalancheBarriers },
        dams: { ...base.dams, ...overrides.dams },
        rocks: { ...base.rocks, ...overrides.rocks },
        cliffs: { ...base.cliffs, ...overrides.cliffs },
        smallObjects: { ...base.smallObjects, ...overrides.smallObjects },
    };
}

function section(value: unknown, path: string, allowed: readonly string[]): Record<string, unknown> {
    if (typeof value !== 'object' || value === null || Array.isArray(value)) {
        throw new Error(`${path || 'rendering style'} must be an object`);
    }
    for (const key of Object.keys(value)) {
        if (!allowed.includes(key)) {
            throw new Error(`Unknown key "${join(path, key)}"; expected one of ${allowed.join(', ')}`);
        }
    }
    return value as Record<string, unknown>;
}

function numbers<K extends string>(section: Record<string, unknown>, path: string, checks: Record<K, Check>): Partial<Record<K, number>> {
    const result: Partial<Record<K, number>> = {};
    for (const key of Object.keys(checks) as K[]) {
        const value = section[key];
        if (value === undefined) continue;
        const check = checks[key];
        if (typeof value !== 'number' || !Number.isFinite(value) || !check(value)) {
            throw new Error(`${join(path, key)} must be ${RANGE.get(check)}`);
        }
        result[key] = value;
    }
    return result;
}

function colorTable(value: unknown, path: string): Record<string, HexColor> {
    if (typeof value !== 'object' || value === null || Array.isArray(value)) throw new Error(`${path} must be an object`);
    return Object.fromEntries(Object.entries(value).map(([key, entry]) => [key, color(entry, join(path, key))]));
}

/** `{ "<min degrees>": "#rrggbb", … }`; a table replaces the default classes as a whole. */
function slopeClasses(value: unknown, path: string): SlopeClass[] {
    const classes = Object.entries(colorTable(value, path)).map(([key, entry]) => {
        const minDegrees = key.trim() === '' ? NaN : Number(key);
        if (!Number.isFinite(minDegrees) || minDegrees < 0 || minDegrees >= 90) {
            throw new Error(`${join(path, key)}: key must be an angle in degrees from 0 to below 90`);
        }
        return { minDegrees, color: entry };
    });
    classes.sort((a, b) => a.minDegrees - b.minDegrees);
    if (classes[0]?.minDegrees !== 0) throw new Error(`${path} must have a class starting at "0"`);
    return classes;
}

function groundColors(landCover: Record<string, unknown>): Partial<Record<(typeof GROUND_COLOR_KEYS)[number], HexColor>> {
    const keys = GROUND_COLOR_KEYS.filter((key) => landCover[key] !== undefined);
    return Object.fromEntries(keys.map((key) => [key, color(landCover[key], `landCover.${key}`)]));
}

/**
 * `[{ "fromM": …, "rockAboveDegrees": … }, …]`, at least one entry, distinct elevations;
 * sorted by `fromM`. A list replaces the default as a whole.
 */
function rockThresholds(value: unknown, path: string): RockThreshold[] {
    if (!Array.isArray(value) || value.length === 0) throw new Error(`${path} must be a non-empty list`);
    const entries = value.map((item: unknown, i) => {
        const entryPath = `${path}[${i}]`;
        const entry = section(item, entryPath, ['fromM', ...Object.keys(ROCK_THRESHOLD_NUMBERS)]);
        const missing = missingKeys(entryPath, entry, ['fromM', ...Object.keys(ROCK_THRESHOLD_NUMBERS)]);
        if (missing.length > 0) throw new Error(`Missing ${missing.join(', ')}`);
        if (typeof entry.fromM !== 'number' || !Number.isFinite(entry.fromM)) throw new Error(`${entryPath}.fromM must be a number`);
        return { fromM: entry.fromM, ...numbers(entry, entryPath, ROCK_THRESHOLD_NUMBERS) } as RockThreshold;
    });
    entries.sort((a, b) => a.fromM - b.fromM);
    if (entries.some((entry, i) => i > 0 && entry.fromM === entries[i - 1]!.fromM)) throw new Error(`${path} must not repeat an elevation`);
    return entries;
}

function color(value: unknown, path: string): HexColor {
    if (typeof value !== 'string' || !/^#[0-9a-f]{6}$/i.test(value)) throw new Error(`${path} must be a colour like "#1f6fd1"`);
    return parseInt(value.slice(1), 16);
}

function missingKeys(path: string, section: object | undefined, keys: readonly string[]): string[] {
    return keys.filter((key) => (section as Record<string, unknown> | undefined)?.[key] === undefined).map((key) => join(path, key));
}

function join(path: string, key: string): string {
    return path ? `${path}.${key}` : key;
}
