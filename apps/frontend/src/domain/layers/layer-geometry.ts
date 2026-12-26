import type { FeatureTarget } from '@/domain/feature-info/feature-info';
import type { Label } from '@/domain/feature-info/labels';
import type { FeatureLayer } from '@/domain/geometry/line-segments';
import type { SolidMesh, SolidTile } from '@/domain/geometry/solid-mesh';
import type { LiftStationOutline } from '@/domain/map-features/building-blocks';
import type { LiftVehicles } from '@/domain/ski/lift-vehicles';
import type { DrapedSurface } from '@/domain/terrain/draped-surface';

/** Everything one map layer draws on the terrain, in the renderer-agnostic form the renderer understands. */
export interface LayerGeometry {
    /** Lines of constant screen width, drawn in this order. */
    lines: FeatureLayer[];
    /** Semi-transparent surfaces lying on the terrain, drawn in this order. */
    surfaces: DrapedSurface[];
    solids: SolidMesh[];
    /**
     * Added ground, e.g. around tunnel portals: three xyz points per triangle (counter-clockwise seen from outside), drawn
     * like the terrain at the same place, whatever that shows.
     */
    ground: Float32Array;
    /** Opaque small objects, shown only near the camera. */
    smallObjects: SolidTile[];
    /** Chairs and cabins moving along their lifts, shown only near the camera (FR-FEAT-023). */
    vehicles: LiftVehicles[];
    /** Flags naming peaks and places, drawn by the renderer as screen-aligned overlays. */
    labels: Label[];
    /** Lifts and runs the pointer can hover and select (FR-FEAT-008). */
    targets: FeatureTarget[];
    /** Lift stations, highlighted together with their lift. */
    liftStations: LiftStationOutline[];
}

export const layerGeometry = (parts: Partial<LayerGeometry>): LayerGeometry => ({
    lines: [],
    surfaces: [],
    solids: [],
    ground: new Float32Array(),
    smallObjects: [],
    vehicles: [],
    labels: [],
    targets: [],
    liftStations: [],
    ...parts,
});
