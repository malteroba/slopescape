import { LocalProjection } from '@/domain/geometry/local-projection';
import { isWithinBounds } from '@/domain/geometry/polyline';
import { type Landmarks, PLACE_KINDS, type Peak, type PlaceKind } from '@/domain/map-data/landmark';
import type { HexColor } from '@/domain/shared/color';
import type { Vec3 } from '@/domain/shared/geo';
import { DEFAULT_UNITS, type UnitSystem, formatElevation } from '@/domain/shared/units';
import type { LabelStyle } from '@/domain/style/rendering-style';
import { type TerrainModel, naturalElevationAt, terrainHeightAt } from '@/domain/terrain/terrain-model';

/** Symbol of a pin; the label view draws it. */
export type PinIcon =
    | 'restaurant'
    | 'hut'
    | 'cafe'
    | 'bar'
    | 'fast-food'
    | 'ski-shop'
    | 'ski-rental'
    | 'ski-school'
    | 'mountain-rescue'
    | 'defibrillator'
    | 'first-aid'
    | 'doctor'
    | 'pharmacy'
    | 'bus'
    | 'train'
    | 'parking'
    | 'peak'
    | 'village'
    | 'town'
    | 'lift'
    | 'chair-lift'
    | 'drag-lift'
    | 't-bar-lift'
    | 'j-bar-lift'
    | 'platter-lift'
    | 'run';

/**
 * A flag standing on the terrain at `position`, with a panel showing `title` and `subtitle`; or, of kind `pin`, a
 * small round marker with an `icon` centred on `position` (restaurants, FR-FEAT-008), its title not shown. A flag
 * with an `icon` carries it as a pin beside its title (peaks, places).
 */
export interface Label {
    id: string;
    kind: 'peak' | 'place' | 'feature' | 'pin';
    /** A pin's feature target, if its id differs (e.g. the two station pins of a lift). */
    targetId?: string;
    icon?: PinIcon;
    /** Background of a pin. */
    color?: HexColor;
    /** Foot of the flag on the terrain, in the local frame. */
    position: Vec3;
    title: string;
    /** Number of a run, shown before the title. */
    ref?: string;
    /** E.g. the elevation of a peak. */
    subtitle?: string;
    /** Not shown farther from the camera, in metres (its category's, `labels.categoryMaxDistances`); `labels.maxDistance` if not given. */
    maxDistance?: number;
    /** Higher first: where flags overlap, the one with the higher priority shows. */
    priority: number;
}

/** Places that get a flag: settlements from a village up; hamlets, single farms and field names are too many. */
const LABELLED_PLACE_KINDS: ReadonlySet<PlaceKind> = new Set(['city', 'town', 'village']);

/**
 * Flags for named peaks and the main places (FR-FEAT-007): cities, towns and villages, and named peaks that are in the
 * top part of the terrain's elevation range (`peakTopFraction`; lower ones are hills in the valley) and the highest
 * within `peakDominance`, so foresummits and side peaks leave room for the main ones. Peaks get their mapped elevation
 * as subtitle, places the terrain's elevation at their node. Saddles and anything outside the terrain are left out.
 * Larger places rank before smaller ones, places before peaks, higher peaks before lower ones; sorted by priority,
 * highest first.
 */
export function buildLabels(
    landmarks: Landmarks,
    model: TerrainModel,
    style: Pick<LabelStyle, 'peakTopFraction' | 'peakDominance'>,
    units: UnitSystem = DEFAULT_UNITS
): Label[] {
    const projection = new LocalProjection(model.origin);
    const { min, max } = model.bounds;
    const labels: Label[] = [];
    for (const place of landmarks.places) {
        const at = projection.toLocal(place.position, 0);
        if (!LABELLED_PLACE_KINDS.has(place.kind) || !isWithinBounds(at, model.bounds)) continue;
        const rank = PLACE_KINDS.length - PLACE_KINDS.indexOf(place.kind);
        const y = terrainHeightAt(model, at.x, at.z);
        labels.push({
            id: place.id,
            kind: 'place',
            icon: place.kind === 'village' ? 'village' : 'town',
            title: place.name,
            // OSM rarely maps the elevation of a place; the terrain's at its node, without the channels of the water
            subtitle: formatElevation(naturalElevationAt(model, at.x, at.z), units),
            priority: PLACE_PRIORITY + rank,
            position: { x: at.x, y, z: at.z },
        });
    }
    // every named peak with its elevation in metres: the mapped one, else the terrain's (scene heights are exaggerated)
    const exaggeration = model.verticalExaggeration;
    const peaks = landmarks.peaks
        .filter((peak): peak is Peak & { name: string } => peak.kind === 'peak' && peak.name !== undefined)
        .map((peak) => {
            const { x, z } = projection.toLocal(peak.position, 0);
            return { peak, x, z, elevation: peak.elevationM ?? naturalElevationAt(model, x, z) };
        });
    const minPeakElevation = (max.y - style.peakTopFraction * (max.y - min.y)) / exaggeration;
    for (const candidate of peaks) {
        const { peak, x, z, elevation } = candidate;
        if (elevation < minPeakElevation || !isWithinBounds({ x, z }, model.bounds)) continue;
        const dominated = peaks.some(
            (other) => other !== candidate && other.elevation > elevation && Math.hypot(other.x - x, other.z - z) < style.peakDominance
        );
        if (dominated) continue;
        labels.push({
            id: peak.id,
            kind: 'peak',
            icon: 'peak',
            title: peak.name,
            ...(peak.elevationM !== undefined && { subtitle: formatElevation(peak.elevationM, units) }),
            priority: elevation,
            position: { x, y: terrainHeightAt(model, x, z), z },
        });
    }
    return labels.sort((a, b) => b.priority - a.priority);
}

/** Above any peak elevation, so places rank before peaks. */
const PLACE_PRIORITY = 100_000;
