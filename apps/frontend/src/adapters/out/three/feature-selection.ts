import { type Scene, Vector3 } from 'three';
import type { FeatureSelectListener } from '@/application/ports/scene-renderer';
import { distanceOnTrack, positionOnTrack } from '@/domain/feature-info/descent-track';
import type { FeatureInfo, FeatureTarget } from '@/domain/feature-info/feature-info';
import { type Pick, type ScreenPoint, pickTarget } from '@/domain/feature-info/feature-picking';
import type { Label } from '@/domain/feature-info/labels';
import type { LayerGeometry } from '@/domain/layers/layer-geometry';
import type { LiftStationOutline } from '@/domain/map-features/building-blocks';
import type { FoundPlace } from '@/domain/map-search/map-search';
import type { Vec3 } from '@/domain/shared/geo';
import { stationEdgesOf } from '@/domain/ski/ski-targets';
import type { TerrainModel } from '@/domain/terrain/terrain-model';
import { intersectTerrain } from '@/domain/terrain/terrain-raycast';
import type { CameraRig } from './camera-rig';
import { FeatureHighlights, type Highlight } from './feature-highlights';
import { HOVER_LAYER, type HtmlLabelView } from './html-label-view';

/** How close the pointer must come to a lift, run or restaurant, in CSS pixels; fingers are less precise. */
const PICK_TOLERANCE_MOUSE_PX = 8;
const PICK_TOLERANCE_TOUCH_PX = 20;
/** Label layer of the stop pins of the shown bus line (FR-FEAT-020). */
const BUS_LINE_PINS = 'bus-line';
/** Label layer of the flag of the selected feature. */
const SELECTION_LAYER = 'feature-selection';

/** The pin of a stop of the shown bus line, in the colour of the selected stop; it belongs to the stop's target. */
function busStopPin(stop: { targetId: string; position: Vec3 }, selected: FeatureTarget): Label {
    return {
        id: `${BUS_LINE_PINS}:${stop.targetId}`,
        targetId: stop.targetId,
        kind: 'pin',
        icon: selected.info.icon,
        ...(selected.info.colors[0] !== undefined && { color: selected.info.colors[0] }),
        position: stop.position,
        title: '',
        priority: 0,
    };
}

/** What the selection works with; `terrain` is the one shown at the moment. */
export interface FeatureSelectionContext {
    canvas: HTMLElement;
    scene: Scene;
    container: HTMLElement;
    rig: CameraRig;
    labels: HtmlLabelView;
    terrain: () => TerrainModel | undefined;
    reducedMotion: () => boolean;
    render: () => void;
}

/** Hovering and selecting lifts, runs and places (FR-FEAT-008): picks them, highlights them and shows their flags. */
export class FeatureSelection {
    /** Lifts and runs the pointer can hover and select, by layer (FR-FEAT-008). */
    private readonly targets = new Map<string, FeatureTarget[]>();
    /** Lift station outlines by layer, highlighted with their lift. */
    private readonly liftStations = new Map<string, LiftStationOutline[]>();
    private readonly highlights: FeatureHighlights;
    private hover: { pick: Pick; highlight: Highlight } | undefined;
    private selection: { pick: Pick; highlight: Highlight } | undefined;
    /** The flag of a peak or place found by the search, instead of a selection (FR-SEARCH-023). */
    private landmark: Label | undefined;
    /** Everything the search finds, given with its last result: also what no layer shows. */
    private findable: readonly FeatureTarget[] = [];
    /** The bus line of the selected stop chosen in its details panel (FR-FEAT-020). */
    private busLine: Highlight | undefined;
    /** Last pointer position over the canvas while no button is pressed; picked once per frame. */
    private hoverPointer: { x: number; y: number } | undefined;
    private hoverDirty = false;
    private readonly listeners: FeatureSelectListener[] = [];

    constructor(private readonly context: FeatureSelectionContext) {
        this.highlights = new FeatureHighlights(context.scene, context.container, context.reducedMotion);
        this.trackHover(context.canvas);
    }

    /** Foot of the flag of the selection, if there is one. */
    get flag(): Vec3 | undefined {
        return this.selection?.pick.point ?? this.landmark?.position;
    }

    onSelect(listener: FeatureSelectListener): void {
        this.listeners.push(listener);
    }

    /** What can be hovered and selected in a layer. */
    setLayer(id: string, { targets, liftStations }: LayerGeometry): void {
        this.targets.set(id, targets);
        this.liftStations.set(id, liftStations);
    }

    /** Ends hovering and selecting what belongs to the layer. */
    removeLayer(id: string): void {
        const old = this.targets.get(id) ?? [];
        this.targets.delete(id);
        this.liftStations.delete(id);
        if (this.hover && old.includes(this.hover.pick.target)) this.setHover(undefined);
        if (this.selection && old.includes(this.selection.pick.target)) {
            this.setSelection(undefined);
            this.listeners.forEach((listener) => listener(undefined));
        }
    }

    /** The terrain goes: ends hovering and selecting altogether. */
    reset(): void {
        this.findable = [];
        if (this.hover) this.setHover(undefined);
        if (!this.selection && !this.landmark) return;
        this.setSelection(undefined);
        this.listeners.forEach((listener) => listener(undefined));
    }

    /** Selects a result of the search and flies to it, whether a layer shows it or not (FR-SEARCH-023). */
    selectFound(found: FoundPlace, others: readonly FeatureTarget[]): void {
        const { labels, rig, render } = this.context;
        this.findable = others;
        this.setHover(undefined);
        if (found.kind === 'feature') {
            const { target, point, title } = found;
            this.setSelection({ target, point, onPin: true, ...(title !== undefined && { title }) });
            rig.flyTo(point, sizeOf(target));
            return;
        }
        this.setSelection(undefined);
        // like the flag of a selection: in front, at full size and from any distance; the layer's own flag gives way to it
        const label = { ...found.label };
        delete label.maxDistance;
        this.landmark = label;
        labels.show(SELECTION_LAYER, [{ ...label, kind: 'feature', priority: Infinity }]);
        rig.flyTo(label.position, 0);
        render();
    }

    /** Once per frame: picks under the pointer if it has moved, and grows new highlights. */
    update(time: number): void {
        if (this.hoverDirty) {
            this.hoverDirty = false;
            this.updateHover();
        }
        if (this.highlights.grow(time)) this.context.render();
    }

    resize(): void {
        this.highlights.resize();
    }

    clear(): void {
        this.setSelection(undefined);
    }

    /** A click or tap: selects the lift, run or restaurant under it, or clears the selection (FR-FEAT-008). */
    select(clientX: number, clientY: number, touch: boolean): void {
        const pick = this.pick(clientX, clientY, touch ? PICK_TOLERANCE_TOUCH_PX : PICK_TOLERANCE_MOUSE_PX);
        if (!pick && !this.selection && !this.landmark) return;
        // the hovered flag becomes the selection flag in place, without being lowered and hoisted again
        const handOver = pick !== undefined && pick.target === this.hover?.pick.target;
        this.setSelection(pick, handOver);
        if (pick) this.setHover(undefined, handOver);
        const distanceM = pick?.target.track && distanceOnTrack(pick.target.track, pick.point);
        this.listeners.forEach((listener) => listener(pick?.target.info, distanceM));
    }

    moveFlag(distanceM: number): void {
        const { container, labels, rig } = this.context;
        const pick = this.selection?.pick;
        if (!this.selection || !pick?.target.track) return;
        const point = positionOnTrack(pick.target.track, distanceM);
        this.selection.pick = { ...pick, point };
        labels.move(SELECTION_LAYER, pick.target.id, point);
        rig.startCentring();
        // flags are HTML over the canvas: the scene itself need not be drawn again
        labels.update(rig.camera, container.clientWidth, container.clientHeight);
    }

    highlightBusLine(id: string | undefined): void {
        if (this.busLine) this.highlights.remove(this.busLine);
        const target = this.selection?.pick.target;
        const line = id !== undefined ? target?.busLines?.find((candidate) => candidate.id === id) : undefined;
        // drawn like a highlight, in the stop's colour; the stop's other lines stay hidden
        this.busLine =
            target && line
                ? this.highlight(
                      { ...target, lines: line.lines, lineColors: line.lines.map(() => target.lineColors[0]!), growFrom: undefined },
                      1,
                      false
                  )
                : undefined;
        // the pins of its stops, also where the transport pins are off; the other pins step back
        this.context.labels.show(BUS_LINE_PINS, target && line ? line.stops.map((stop) => busStopPin(stop, target)) : [], {
            instant: true,
        });
        this.context.labels.focusPins(target && line ? BUS_LINE_PINS : undefined);
        this.context.render();
    }

    previewBusStop(targetId: string | undefined): void {
        const selected = this.selection?.pick.target;
        // the selected stop shows its flag already
        const target = targetId !== undefined && targetId !== selected?.id ? this.targetOf(targetId) : undefined;
        const stop = selected?.busLines?.flatMap((line) => line.stops).find((candidate) => candidate.targetId === targetId);
        // on its roof, else on its line pin, which the flag then raises
        const point = target?.flagAnchor ?? stop?.position;
        this.setHover(target && point ? { target, point, onPin: true } : undefined);
    }

    selectBusStop(targetId: string, lineId: string): FeatureInfo | undefined {
        const target = this.targetOf(targetId);
        const stop = this.selection?.pick.target.busLines
            ?.find((line) => line.id === lineId)
            ?.stops.find((candidate) => candidate.targetId === targetId);
        const point = target?.flagAnchor ?? stop?.position;
        if (!target || !point) return undefined;
        // the flag of the hovered stop (previewBusStop) becomes the selection flag in place
        const handOver = target === this.hover?.pick.target;
        this.setSelection({ target, point, onPin: true }, handOver);
        this.setHover(undefined, handOver);
        this.highlightBusLine(lineId);
        return target.info;
    }

    /** Hover with the mouse (no button pressed): picked once per frame in the animation loop. */
    private trackHover(element: HTMLElement): void {
        element.addEventListener('pointermove', (event) => {
            if (event.pointerType !== 'mouse') return;
            this.hoverPointer = event.buttons === 0 ? { x: event.clientX, y: event.clientY } : undefined;
            this.hoverDirty = true;
        });
        element.addEventListener('pointerleave', () => {
            this.hoverPointer = undefined;
            this.hoverDirty = true;
        });
    }

    private updateHover(): void {
        const pick = this.hoverPointer && this.pick(this.hoverPointer.x, this.hoverPointer.y, PICK_TOLERANCE_MOUSE_PX);
        // the selected feature already shows its flag and highlight
        const selected = this.selection?.pick.target;
        const shown = pick && !(selected && isSameFeature(pick.target, selected)) ? pick : undefined;
        // onto or off a pin of the same target (unless the flag stands there anyway), the flag is shown anew: it raises
        // that pin or brings its own
        const previous = this.hover?.pick;
        const samePlace =
            previous !== undefined &&
            shown !== undefined &&
            (previous.onPin || shown.onPin ? samePoint(previous.point, shown.point) : true);
        if (shown && this.hover && previous?.target === shown.target && samePlace) {
            // the flag follows the pointer along the line
            this.hover.pick = shown;
            this.context.labels.move(HOVER_LAYER, shown.target.id, shown.point);
            this.context.render();
        } else {
            // from one way of a forked run to another, the flag stays up
            const sameRun = shown?.target.runId !== undefined && shown.target.runId === previous?.target.runId;
            this.setHover(shown, sameRun);
        }
        if (this.context.canvas.style.cursor !== 'grabbing') this.context.canvas.style.cursor = pick ? 'pointer' : '';
    }

    private setHover(pick: Pick | undefined, instant = false): void {
        if (this.hover) this.highlights.remove(this.hover.highlight);
        this.hover = pick && { pick, highlight: this.highlight(pick.target, 0.75, !instant) };
        this.context.labels.show(HOVER_LAYER, pick ? [this.featureLabel(pick)] : [], { instant });
        this.context.render();
    }

    private setSelection(pick: Pick | undefined, instant = false): void {
        if (this.selection) this.highlights.remove(this.selection.highlight);
        if (this.busLine) {
            this.highlights.remove(this.busLine);
            this.context.labels.show(BUS_LINE_PINS, [], { instant: true });
            this.context.labels.focusPins(undefined);
        }
        this.busLine = undefined;
        this.landmark = undefined;
        this.selection = pick && { pick, highlight: this.highlight(pick.target, 1, !instant) };
        this.context.rig.stopCentring();
        if (pick) this.context.rig.startCentring();
        this.context.labels.show(SELECTION_LAYER, pick ? [this.featureLabel(pick)] : [], { instant });
        this.context.render();
    }

    private featureLabel({ target, point, title }: Pick): Label {
        return {
            id: target.id,
            kind: 'feature',
            icon: target.info.icon,
            ...(target.info.colors[0] !== undefined && { color: target.info.colors[0] }),
            position: point,
            // a lift hovered on its station pin names the station
            title: title ?? target.info.title,
            // left out where the title has it already (`FeatureInfo.ref`)
            ...(target.info.kind === 'run' && target.info.ref !== undefined && { ref: target.info.ref }),
            // e.g. an unnamed restaurant: its category is the title
            ...(target.info.subtitle !== '' && { subtitle: target.info.subtitle }),
            priority: Infinity,
        };
    }

    /** Highlights a target, a lift together with its station buildings. */
    private highlight(target: FeatureTarget, opacity: number, animate: boolean): Highlight {
        const stations = stationEdgesOf(target, this.allTargets(), [...this.liftStations.values()].flat());
        return this.highlights.add(target, stations, opacity, animate);
    }

    /** Of the shown layers, else of what the search finds. */
    private targetOf(id: string): FeatureTarget | undefined {
        const byId = (candidate: FeatureTarget): boolean => candidate.id === id;
        return this.allTargets().find(byId) ?? this.findable.find(byId);
    }

    private allTargets(): FeatureTarget[] {
        return [...this.targets.values()].flat();
    }

    /** The lift, run or restaurant under a point of the canvas, if any. */
    private pick(clientX: number, clientY: number, tolerancePx: number): Pick | undefined {
        const terrain = this.context.terrain();
        if (!terrain) return undefined;
        const targets = this.allTargets();
        if (targets.length === 0) return undefined;
        const rect = this.context.canvas.getBoundingClientRect();
        const ray = this.context.rig.pointerRay(clientX, clientY);
        const ground = intersectTerrain(terrain, ray.origin, ray.direction);
        const { camera } = this.context.rig;
        const { position } = camera;
        const projected = new Vector3();
        // pixels per metre at distance 1 (perspective camera, vertical field of view)
        const pxPerMAtOne = rect.height / (2 * Math.tan((camera.fov * Math.PI) / 360));
        const toScreen = (p: Vec3): ScreenPoint | undefined => {
            projected.set(p.x, p.y, p.z).project(camera);
            if (projected.z > 1 || projected.z < -1) return undefined;
            const depth = Math.hypot(p.x - position.x, p.y - position.y, p.z - position.z);
            return {
                x: rect.left + ((projected.x + 1) / 2) * rect.width,
                y: rect.top + ((1 - projected.y) / 2) * rect.height,
                depth,
                pxPerM: pxPerMAtOne / Math.max(depth, 1),
            };
        };
        return pickTarget(
            targets,
            toScreen,
            {
                x: clientX,
                y: clientY,
                ...(ground && {
                    groundDepth: Math.hypot(ground.x - position.x, ground.y - position.y, ground.z - position.z),
                }),
            },
            tolerancePx,
            (targetId, foot) => this.context.labels.pinShiftPx(targetId, foot)
        );
    }
}

const samePoint = (a: Vec3, b: Vec3): boolean => a.x === b.x && a.y === b.y && a.z === b.z;

/** Whether two targets are the same thing, one built for its layer and one for the search; run ids depend on the shown runs. */
function isSameFeature(a: FeatureTarget, b: FeatureTarget): boolean {
    if (a === b) return true;
    if (a.info.kind !== b.info.kind || a.info.title !== b.info.title || a.lines.length !== b.lines.length) return false;
    const [startA, startB, endA, endB] = [a.lines[0]?.[0], b.lines[0]?.[0], a.lines.at(-1)?.at(-1), b.lines.at(-1)?.at(-1)];
    return !!startA && !!startB && !!endA && !!endB && samePoint(startA, startB) && samePoint(endA, endB);
}

/** How far a target reaches on the map, in metres. */
function sizeOf({ lines }: FeatureTarget): number {
    let [minX, maxX, minZ, maxZ] = [Infinity, -Infinity, Infinity, -Infinity];
    for (const { x, z } of lines.flat()) {
        minX = Math.min(minX, x);
        maxX = Math.max(maxX, x);
        minZ = Math.min(minZ, z);
        maxZ = Math.max(maxZ, z);
    }
    return maxX >= minX ? Math.hypot(maxX - minX, maxZ - minZ) : 0;
}
