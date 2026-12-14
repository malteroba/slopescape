import type { Vec3 } from './geo';
import { type Landmarks, PLACE_KINDS, type Peak, type PlaceKind } from './landmark';
import { LocalProjection } from './local-projection';
import type { LabelStyle } from './rendering-style';
import { type TerrainModel, terrainHeightAt } from './terrain-model';

/** A flag standing on the terrain at `position`, with a panel showing `title` and `subtitle`. */
export interface Label {
    id: string;
    kind: 'peak' | 'place' | 'feature';
    /** Foot of the flag on the terrain, in the local frame. */
    position: Vec3;
    title: string;
    /** E.g. the elevation of a peak. */
    subtitle?: string;
    /** Higher first: where flags overlap, the one with the higher priority shows. */
    priority: number;
}

/** Places that get a flag: settlements from a village up; hamlets, single farms and field names are too many. */
const LABELLED_PLACE_KINDS: ReadonlySet<PlaceKind> = new Set(['city', 'town', 'village']);

/**
 * Flags for named peaks and the main places (FR-FEAT-007): cities, towns and villages, and named peaks that are in the
 * top part of the terrain's elevation range (`peakTopFraction`; lower ones are hills in the valley) and the highest
 * within `peakDominance`, so foresummits and side peaks leave room for the main ones; peaks get their elevation as
 * subtitle. Saddles and anything outside the terrain are left out.
 * Larger places rank before smaller ones, places before peaks, higher peaks before lower ones; sorted by priority,
 * highest first.
 */
export function buildLabels(
    landmarks: Landmarks,
    model: TerrainModel,
    style: Pick<LabelStyle, 'peakTopFraction' | 'peakDominance'>
): Label[] {
    const projection = new LocalProjection(model.origin);
    const { min, max } = model.bounds;
    const inside = ({ x, z }: { x: number; z: number }): boolean => x >= min.x && x <= max.x && z >= min.z && z <= max.z;
    const labels: Label[] = [];
    for (const place of landmarks.places) {
        const at = projection.toLocal(place.position, 0);
        if (!LABELLED_PLACE_KINDS.has(place.kind) || !inside(at)) continue;
        const rank = PLACE_KINDS.length - PLACE_KINDS.indexOf(place.kind);
        labels.push({
            id: place.id,
            kind: 'place',
            title: place.name,
            priority: PLACE_PRIORITY + rank,
            position: { x: at.x, y: terrainHeightAt(model, at.x, at.z), z: at.z },
        });
    }
    // every named peak with its elevation in metres: the mapped one, else the terrain's (scene heights are exaggerated)
    const exaggeration = model.verticalExaggeration;
    const peaks = landmarks.peaks
        .filter((peak): peak is Peak & { name: string } => peak.kind === 'peak' && peak.name !== undefined)
        .map((peak) => {
            const { x, z } = projection.toLocal(peak.position, 0);
            return { peak, x, z, elevation: peak.elevationM ?? terrainHeightAt(model, x, z) / exaggeration };
        });
    const minPeakElevation = (max.y - style.peakTopFraction * (max.y - min.y)) / exaggeration;
    for (const candidate of peaks) {
        const { peak, x, z, elevation } = candidate;
        if (elevation < minPeakElevation || !inside({ x, z })) continue;
        const dominated = peaks.some(
            (other) => other !== candidate && other.elevation > elevation && Math.hypot(other.x - x, other.z - z) < style.peakDominance
        );
        if (dominated) continue;
        labels.push({
            id: peak.id,
            kind: 'peak',
            title: peak.name,
            ...(peak.elevationM !== undefined && { subtitle: `${Math.round(peak.elevationM)} m` }),
            priority: elevation,
            position: { x, y: terrainHeightAt(model, x, z), z },
        });
    }
    return labels.sort((a, b) => b.priority - a.priority);
}

/** Above any peak elevation, so places rank before peaks. */
const PLACE_PRIORITY = 100_000;
