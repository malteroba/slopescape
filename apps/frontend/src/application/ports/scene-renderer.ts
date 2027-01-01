import type { FeatureInfo, FeatureTarget } from '@/domain/feature-info/feature-info';
import type { SnowCover } from '@/domain/geometry/solid-mesh';
import type { LayerGeometry } from '@/domain/layers/layer-geometry';
import type { LandCoverDrawnKind } from '@/domain/map-data/land-cover';
import type { FoundPlace } from '@/domain/map-search/map-search';
import type { HexColor } from '@/domain/shared/color';
import type { AirTemperature } from '@/domain/ski-areas/weather';
import type { TerrainLight } from '@/domain/terrain/terrain-light';
import type { TerrainModel } from '@/domain/terrain/terrain-model';
import type { ViewState } from '@/domain/view/view-state';

/**
 * How the terrain surface is coloured; an image is north up and spans the terrain's bounding box. Facet colours are
 * one sRGB colour (0–1) per triangle of the terrain's `indices`. Land cover is an image of the kinds
 * (`LandCoverRasterizer`), drawn in their `colors` with sharp edges over the ground, whose sRGB colours (0–1) are per
 * triangle of a low-poly terrain and per vertex of the full grid. `forestSnow` lies on the forest areas like on the canopy.
 */
export type SurfaceAppearance =
    | { kind: 'vertex-colors'; colors: Float32Array }
    | { kind: 'facet-colors'; colors: Float32Array }
    | { kind: 'image'; image: Blob }
    | {
          kind: 'land-cover';
          image: ImageBitmap;
          colors: Readonly<Record<LandCoverDrawnKind, HexColor>>;
          forestSnow: SnowCover;
          groundColors: Float32Array;
      };

export type FeatureSelectListener = (info: FeatureInfo | undefined, distanceM?: number) => void;

export interface SceneRenderer {
    /**
     * Replaces the displayed terrain (coloured with `model.colors`), removes all layers and moves the camera to `view`;
     * a renderer that is still loading resolves once the terrain is shown.
     */
    showTerrain(model: TerrainModel, view: ViewState): void | Promise<void>;
    /** Removes the terrain and all layers (list of ski areas). */
    clear(): void;
    /** Moves the camera without changing the scene content. */
    setView(view: ViewState): void;
    /** Changes the colouring of the current terrain surface; resolves once it is visible. */
    setSurface(appearance: SurfaceAppearance): Promise<void>;
    /**
     * Lays the air temperature by height (at least two, ascending) over the current terrain and the solids on it, with a
     * line at 0 °C (FR-TEX-008); `undefined` removes it, as another terrain does.
     */
    setTemperatures(temperatures: readonly AirTemperature[] | undefined): void;
    /** Shades the current terrain and everything on it with baked cast shadows and sky visibility (ADR-0040). */
    setTerrainLight(light: TerrainLight): void;
    /**
     * Shows a map layer on top of the current terrain, whatever its surface; replaces the layer with the same id. Surfaces and
     * lines at the same height cover those of layers with a lower `drawOrder` (an integer from 0), whichever is shown first.
     */
    showLayer(id: string, geometry: LayerGeometry, drawOrder: number): void;
    /** Removes a map layer; does nothing if it is not shown. */
    removeLayer(id: string): void;
    /** Registers a listener called with the camera view whenever the camera comes to rest after moving. */
    onViewChange(listener: (view: ViewState) => void): void;
    /**
     * Registers a listener called with the camera view of every rendered frame, also while the camera moves, and with undefined
     * once no terrain is shown; it has to be fast.
     */
    onViewRender(listener: (view: ViewState | undefined) => void): void;
    /**
     * Registers a listener called when the user selects a lift, run or restaurant, or clicks beside one (undefined); with
     * the distance of the flag along a run's elevation profile, if it stands on that way (FR-FEAT-021).
     */
    onFeatureSelect(listener: FeatureSelectListener): void;
    /** Moves the flag of the selected run to a distance along its elevation profile; does nothing for other features. */
    moveSelectionFlag(distanceM: number): void;
    /** Removes the selection highlight and flag, without calling the listeners. */
    clearFeatureSelection(): void;
    /** Renders at most this many pixels per CSS pixel while the camera rests (FR-SET-002). */
    setMaxPixelRatio(ratio: number): void;
    /**
     * Highlights the ways of a bus line of the selected stop (`FeatureTarget.busLines`, FR-FEAT-020), replacing the one
     * shown before; `undefined` removes it. A new selection removes it too.
     */
    highlightBusLine(id: string | undefined): void;
    /**
     * Shows the hover flag of a stop of the shown bus line (by its target id), as if the pointer were on it, e.g. while
     * its entry in the line's stop list is hovered; `undefined` removes it.
     */
    previewBusStop(targetId: string | undefined): void;
    /**
     * Selects a stop of the shown bus line (highlight, flag) and keeps the line shown, without calling the select listeners;
     * the stop's details, undefined if it is not shown.
     */
    selectBusStop(targetId: string, lineId: string): FeatureInfo | undefined;
    /**
     * Flies to a result of the search and selects it (highlight, flag; a peak or place gets its flag alone), whether its
     * layer shows it or not, without calling the select listeners (FR-SEARCH-023). `others`: everything that can be found,
     * so that a bus stop leads to the stops of its lines while they are hidden.
     */
    showFoundPlace(found: FoundPlace, others: readonly FeatureTarget[]): void;
}
