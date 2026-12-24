import type { Object3D, Scene } from 'three';
import { LineMaterial } from 'three/examples/jsm/lines/LineMaterial.js';
import { LineSegments2 } from 'three/examples/jsm/lines/LineSegments2.js';
import { LineSegmentsGeometry } from 'three/examples/jsm/lines/LineSegmentsGeometry.js';
import type { FeatureTarget } from '@/domain/feature-info/feature-info';
import { hexToRgb } from '@/domain/shared/color';
import type { Vec3 } from '@/domain/shared/geo';
import { disposeObject } from './scene-objects';
import { toLinear } from './vertex-colors';

/** Highlight of the hovered or selected lift, run or restaurant: a white halo with the feature's colour on top. */
const HIGHLIGHT_HALO_PX = 9;
const HIGHLIGHT_CORE_PX = 4;
/** Drawn after all layers. */
const HIGHLIGHT_RENDER_ORDER = 10_000;
/** A highlight with a `growFrom` point grows from it to its full size in this time (as fast as a flag is hoisted). */
const HIGHLIGHT_GROW_MS = 250;
/** Depth bias of the highlight towards the camera (stronger than the run surfaces' -1). */
const HIGHLIGHT_POLYGON_OFFSET = -4;

/** The lines of one highlight: the halo and the core on top of it. */
export type Highlight = readonly LineSegments2[];

/** The highlights of the hovered and selected lifts, runs and places in the scene (FR-FEAT-008). */
export class FeatureHighlights {
    private readonly shown = new Set<Highlight>();
    /** Highlights growing from a point (`FeatureTarget.growFrom`), with the time they started. */
    private growing: { lines: Highlight; from: Vec3; start: number }[] = [];

    constructor(
        private readonly scene: Scene,
        /** Its size is the resolution of the lines. */
        private readonly container: Pick<HTMLElement, 'clientWidth' | 'clientHeight'>,
        private readonly reducedMotion: () => boolean
    ) {}

    /** Highlights a target, a lift together with the edges of its `stations`. */
    add(target: FeatureTarget, stations: readonly Vec3[][], opacity: number, animate: boolean): Highlight {
        const positions: number[] = [];
        // the core shows every piece in its own colour (a run may change difficulty on its way)
        const colors: number[] = [];
        const lines = [...target.lines, ...stations];
        const lineColors = [...target.lineColors, ...stations.map(() => target.lineColors[0]!)];
        lines.forEach((line, l) => {
            const rgb = hexToRgb(lineColors[l]!);
            for (let i = 1; i < line.length; i++) {
                const a = line[i - 1]!;
                const b = line[i]!;
                positions.push(a.x, a.y, a.z, b.x, b.y, b.z);
                colors.push(...rgb, ...rgb);
            }
        });
        const coreColors = toLinear(Float32Array.from(colors));
        const highlight = [
            { width: HIGHLIGHT_HALO_PX, colors: undefined },
            { width: HIGHLIGHT_CORE_PX, colors: coreColors },
        ].map(({ width, colors: vertexColors }, i) => {
            const geometry = new LineSegmentsGeometry();
            geometry.setPositions(positions);
            if (vertexColors) geometry.setColors(vertexColors);
            const material = new LineMaterial({
                linewidth: width,
                color: 0xffffff,
                vertexColors: vertexColors !== undefined,
                transparent: true,
                opacity,
                depthWrite: false,
                // pulled towards the camera like the run surfaces, so the terrain does not cut holes into it from afar
                polygonOffset: true,
                polygonOffsetFactor: HIGHLIGHT_POLYGON_OFFSET,
                polygonOffsetUnits: HIGHLIGHT_POLYGON_OFFSET,
            });
            material.resolution.set(this.container.clientWidth, this.container.clientHeight);
            const line = new LineSegments2(geometry, material);
            line.renderOrder = HIGHLIGHT_RENDER_ORDER + i;
            return line;
        });
        this.scene.add(...highlight);
        this.shown.add(highlight);
        if (target.growFrom && animate && !this.reducedMotion()) {
            this.growing.push({ lines: highlight, from: target.growFrom, start: performance.now() });
            scaleAbout(highlight, target.growFrom, 0);
        }
        return highlight;
    }

    remove(lines: Highlight): void {
        this.growing = this.growing.filter((growth) => growth.lines !== lines);
        this.shown.delete(lines);
        for (const line of lines) disposeObject(this.scene, line);
    }

    /** Grows the highlights started by `add` (ease-out, like the flag's pole), one step per frame; false if none grows. */
    grow(time: number): boolean {
        if (this.growing.length === 0) return false;
        for (const growth of this.growing) {
            const t = Math.min(Math.max((time - growth.start) / HIGHLIGHT_GROW_MS, 0), 1);
            scaleAbout(growth.lines, growth.from, 1 - (1 - t) ** 3);
        }
        this.growing = this.growing.filter((growth) => time - growth.start < HIGHLIGHT_GROW_MS);
        return true;
    }

    resize(): void {
        for (const line of [...this.shown].flat()) line.material.resolution.set(this.container.clientWidth, this.container.clientHeight);
    }
}

/** Scales lines by `scale` about the point `from` (0: all at the point, 1: as built). */
function scaleAbout(lines: readonly Object3D[], from: Vec3, scale: number): void {
    for (const line of lines) {
        line.scale.setScalar(scale);
        line.position.set(from.x * (1 - scale), from.y * (1 - scale), from.z * (1 - scale));
    }
}
