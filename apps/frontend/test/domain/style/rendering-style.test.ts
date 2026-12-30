import { describe, expect, it } from 'vitest';
import {
    DEFAULT_RENDERING_STYLE,
    completeRenderingStyle,
    parseRenderingStyle,
    resolveRenderingStyle,
} from '@/domain/style/rendering-style';
import shipped from '../../../public/rendering-style.json';

describe('DEFAULT_RENDERING_STYLE', () => {
    it('is the shipped rendering-style.json', () => {
        expect(DEFAULT_RENDERING_STYLE).toEqual(parseRenderingStyle(shipped));
    });
});

describe('parseRenderingStyle', () => {
    it.each([
        [{ piste: {} }, 'Unknown key "piste"'],
        [{ runs: { areaOpacty: 0.3 } }, 'Unknown key "runs.areaOpacty"'],
        [{ runs: { areaOpacity: 1.5 } }, 'runs.areaOpacity must be a number between 0 and 1'],
        [{ runs: { outlineWidth: '2' } }, 'runs.outlineWidth must be a number greater than 0'],
        [{ lifts: { vehiclesMove: 1 } }, 'lifts.vehiclesMove must be true or false'],
        [{ lifts: { cableHeight: -1 } }, 'lifts.cableHeight must be a number ≥ 0'],
        [{ terrain: { verticalExaggeration: 0 } }, 'terrain.verticalExaggeration must be a number greater than 0'],
        [{ lifts: { color: 'red' } }, 'lifts.color must be a colour like "#1f6fd1"'],
        [{ runs: { colors: { uses: { sled: '#12345' } } } }, 'runs.colors.uses.sled must be a colour'],
        [{ runs: { colors: { difficulty: { easy: '#1f6fd1' } } } }, 'Unknown key "runs.colors.difficulty.easy"'],
        [{ terrain: { slopeColors: { '10': '#ffffff' } } }, 'terrain.slopeColors must have a class starting at "0"'],
        [{ terrain: { slopeColors: { '0': '#ffffff', 'steep': '#ff0000' } } }, 'terrain.slopeColors.steep: key must be an angle'],
        [{ terrain: { slopeColors: { '0': '#ffffff', '90': '#ff0000' } } }, 'terrain.slopeColors.90: key must be an angle'],
        [{ terrain: { slopeGradient: 'yes' } }, 'terrain.slopeGradient must be true or false'],
        [{ buildings: { colors: { castle: '#ffffff' } } }, 'Unknown key "buildings.colors.castle"'],
        [{ buildings: { liftStation: { length: 0 } } }, 'buildings.liftStation.length must be a number greater than 0'],
        [{ buildings: { colors: { hut: 'brown' } } }, 'buildings.colors.hut must be a colour'],
        [{ forest: { heightVariation: 2 } }, 'forest.heightVariation must be a number between 0 and 1'],
        [{ forest: { colors: { leaf: '#00ff00' } } }, 'Unknown key "forest.colors.leaf"'],
        [{ terrain: { creaseAngleDegrees: 200 } }, 'terrain.creaseAngleDegrees must be an angle between 0 and 180'],
        [{ terrain: { maxErrorM: -1 } }, 'terrain.maxErrorM must be a number ≥ 0'],
        [{ terrain: { steepErrorM: 0 } }, 'terrain.steepErrorM must be a number greater than 0'],
        [{ terrain: { sunAzimuthDegrees: 361 } }, 'terrain.sunAzimuthDegrees must be an angle between 0 and 360'],
        [{ terrain: { calmShare: 1.5 } }, 'terrain.calmShare must be a number between 0 and 1'],
        [{ landCover: { rockThresholds: [] } }, 'landCover.rockThresholds must be a non-empty list'],
        [
            { landCover: { rockThresholds: [{ fromM: 0, rockAboveDegrees: 95 }] } },
            'landCover.rockThresholds[0].rockAboveDegrees must be an angle between 0 and 90',
        ],
        [{ landCover: { ridgeBonusDegrees: -1 } }, 'landCover.ridgeBonusDegrees must be an angle between 0 and 90'],
        [{ landCover: { rockThresholds: [{ fromM: 0 }] } }, 'Missing landCover.rockThresholds[0].rockAboveDegrees'],
        [
            {
                landCover: {
                    rockThresholds: [
                        { fromM: 100, rockAboveDegrees: 30 },
                        { fromM: 100, rockAboveDegrees: 20 },
                    ],
                },
            },
            'landCover.rockThresholds must not repeat an elevation',
        ],
        [{ landCover: { valley: 'grey' } }, 'landCover.valley must be a colour'],
        [{ landCover: { groundRock: 'grey' } }, 'landCover.groundRock must be a colour'],
        [{ water: { lakeColor: 'ice' } }, 'water.lakeColor must be a colour'],
        [{ water: { riverWidth: 0 } }, 'water.riverWidth must be a number greater than 0'],
        [{ streams: { color: '#12345' } }, 'streams.color must be a colour'],
        [{ streams: { offset: -1 } }, 'streams.offset must be a number ≥ 0'],
        [{ streams: { opacity: 2 } }, 'streams.opacity must be a number between 0 and 1'],
        [{ roads: { color: 'grey' } }, 'roads.color must be a colour like "#1f6fd1"'],
        [{ roads: { widths: { primary: 0 } } }, 'roads.widths.primary must be a number greater than 0'],
        [{ roads: { widths: { track: 3 } } }, 'Unknown key "roads.widths.track"'],
        [{ streams: { maxViewDistance: 0 } }, 'streams.maxViewDistance must be a number greater than 0'],
        [{ labels: { peakTopFraction: 1.5 } }, 'labels.peakTopFraction must be a number between 0 and 1'],
        [{ labels: { maxDistance: 0 } }, 'labels.maxDistance must be a number greater than 0'],
        [{ labels: { size: 1 } }, 'labels.size'],
        [{ labels: { categoryMaxDistances: { medical: 0 } } }, 'labels.categoryMaxDistances.medical must be a number greater than 0'],
        [{ labels: { categoryMaxDistances: { huts: 1 } } }, 'labels.categoryMaxDistances.huts'],
        [{ transport: { parkingColor: 'blue' } }, 'transport.parkingColor must be a colour'],
        [{ transport: { fuelColor: '#ff0000' } }, 'Unknown key "transport.fuelColor"'],
        [{ skiServices: { color: 'purple' } }, 'skiServices.color must be a colour'],
        [{ medical: { color: 'red' } }, 'medical.color must be a colour'],
        [{ rocks: { sizeVariation: 1.5 } }, 'rocks.sizeVariation must be a number between 0 and 1'],
        [{ rocks: { maxBoulders: -1 } }, 'rocks.maxBoulders must be a number ≥ 0'],
        [{ rocks: { colors: { boulder: '#888888' } } }, 'Unknown key "rocks.colors"'],
        [{ dams: { crownWidth: 0 } }, 'dams.crownWidth must be a number greater than 0'],
        [{ dams: { pieceLength: 0 } }, 'dams.pieceLength must be a number greater than 0'],
        [{ cliffs: { color: '#888888' } }, 'Unknown key "cliffs.color"'],
        [{ cliffs: { snowCover: 2 } }, 'cliffs.snowCover must be a number between 0 and 1'],
        [{ cliffs: { brightness: 0 } }, 'cliffs.brightness must be a number greater than 0'],
        [{ smallObjects: { boulderDistancePerMetre: 0 } }, 'smallObjects.boulderDistancePerMetre must be a number greater than 0'],
        [{ runs: [] }, 'runs must be an object'],
        [null, 'rendering style must be an object'],
    ])('rejects %j', (json, message) => {
        expect(() => parseRenderingStyle(json)).toThrow(message);
    });

    it('accepts colours for other uses without a default', () => {
        expect(parseRenderingStyle({ runs: { colors: { uses: { playground: '#000000' } } } })).toEqual({
            runs: { colors: { uses: { playground: 0 } } },
        });
    });

    it('reads slope colours as classes sorted by lower bound', () => {
        expect(parseRenderingStyle({ terrain: { slopeColors: { '0': '#ffffff', '27.5': '#ff0000', '5': '#00ff00' } } })).toEqual({
            terrain: {
                slopeColors: [
                    { minDegrees: 0, color: 0xffffff },
                    { minDegrees: 5, color: 0x00ff00 },
                    { minDegrees: 27.5, color: 0xff0000 },
                ],
            },
        });
    });

    it('reads rock thresholds sorted by elevation', () => {
        const high = { fromM: 2600, rockAboveDegrees: 25 };
        const low = { fromM: 1800, rockAboveDegrees: 35 };

        expect(parseRenderingStyle({ landCover: { rockThresholds: [high, low] } })).toEqual({ landCover: { rockThresholds: [low, high] } });
    });
});

describe('lifts.vehiclesMove (FR-FEAT-023)', () => {
    it('is off by default and can be switched on', () => {
        expect(DEFAULT_RENDERING_STYLE.lifts.vehiclesMove).toBe(false);
        expect(parseRenderingStyle({ lifts: { vehiclesMove: true } })).toEqual({ lifts: { vehiclesMove: true } });
    });
});

describe('completeRenderingStyle', () => {
    it('names every missing key', () => {
        const { lifts, ...rest } = DEFAULT_RENDERING_STYLE;
        const { unknown, ...colors } = rest.runs.colors;
        expect(lifts).toBeDefined();
        expect(unknown).toBeDefined();
        expect(() => completeRenderingStyle({ ...rest, runs: { ...rest.runs, colors } })).toThrow(
            'missing runs.colors.unknown, lifts.lineWidth, lifts.cableHeight, lifts.cableClearance, lifts.pylonMinHeight, lifts.pylonMaxHeight, lifts.pylonWidth, lifts.cableSpacing, lifts.surfaceOffset, lifts.tunnelDashM, lifts.vehicleDistance, lifts.color, lifts.chairColor, lifts.cabinColor, lifts.vehiclesMove'
        );
    });
});

describe('resolveRenderingStyle', () => {
    it('returns the defaults without overrides', () => {
        expect(resolveRenderingStyle({})).toEqual(DEFAULT_RENDERING_STYLE);
    });

    it('overrides single values, merges run colour tables per key and replaces slope colours', () => {
        const slopeColors = [{ minDegrees: 0, color: 0x000000 }];
        const style = resolveRenderingStyle({
            terrain: { verticalExaggeration: 1.5, slopeColors },
            runs: { outlineOpacity: 0.6, colors: { uses: { sled: 0x123456 }, unknown: 0xffffff } },
        });

        expect(style.terrain.verticalExaggeration).toBe(1.5);
        expect(style.terrain.slopeColors).toEqual(slopeColors);
        expect(style.runs.outlineOpacity).toBe(0.6);
        expect(style.runs.areaOpacity).toBe(DEFAULT_RENDERING_STYLE.runs.areaOpacity);
        expect(style.runs.colors.uses).toEqual({ ...DEFAULT_RENDERING_STYLE.runs.colors.uses, sled: 0x123456 });
        expect(style.runs.colors.difficulty).toEqual(DEFAULT_RENDERING_STYLE.runs.colors.difficulty);
        expect(style.runs.colors.unknown).toBe(0xffffff);
        expect(style.lifts).toEqual(DEFAULT_RENDERING_STYLE.lifts);
    });

    it('merges building colours, default heights and lift station dimensions per key', () => {
        const style = resolveRenderingStyle({
            buildings: { levelHeight: 2.5, liftStation: { height: 12 }, colors: { hut: 0x123456 }, defaultHeights: { religious: 25 } },
        });
        const defaults = DEFAULT_RENDERING_STYLE.buildings;

        expect(style.buildings).toEqual({
            levelHeight: 2.5,
            snowCover: defaults.snowCover,
            liftStation: { ...defaults.liftStation, height: 12 },
            colors: { ...defaults.colors, hut: 0x123456 },
            defaultHeights: { ...defaults.defaultHeights, religious: 25 },
        });
    });

    it('merges rock values and colours per key', () => {
        const style = resolveRenderingStyle({ rocks: { rockSpacing: 30 }, cliffs: { ribWidth: 25 } });

        expect(style.rocks).toEqual({ ...DEFAULT_RENDERING_STYLE.rocks, rockSpacing: 30 });
        expect(style.cliffs).toEqual({ ...DEFAULT_RENDERING_STYLE.cliffs, ribWidth: 25 });
    });

    it('merges small-object distances per key (NFR-PERF-005)', () => {
        const style = resolveRenderingStyle({ smallObjects: { treeDistancePerMetre: 150 } });

        expect(style.smallObjects).toEqual({ ...DEFAULT_RENDERING_STYLE.smallObjects, treeDistancePerMetre: 150 });
    });
});
