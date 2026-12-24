import type { PerspectiveCamera, WebGLRenderer } from 'three';
import { RenderStatsOverlay } from './render-stats-overlay';

/** How often the stats panel is refreshed. */
const STATS_INTERVAL_MS = 500;

/** Measures the rendering for the stats panel (FR-SET-007); nothing is measured while it is hidden. */
export class RenderStats {
    private stats: { overlay: RenderStatsOverlay; since: number; frames: number; renderMs: number } | undefined;

    constructor(
        private readonly container: HTMLElement | undefined,
        private readonly isVisible: () => boolean
    ) {}

    /** Once per frame: shows or hides the panel as set and refreshes it now and then. */
    update(time: number, renderer: WebGLRenderer, camera: PerspectiveCamera): void {
        this.toggle();
        this.show(time, renderer, camera);
    }

    /** The scene was rendered in `ms`. */
    count(ms: number): void {
        if (!this.stats) return;
        this.stats.frames++;
        this.stats.renderMs += ms;
    }

    /** Adds or removes the stats panel when the setting has changed; nothing is measured without it. */
    private toggle(): void {
        const visible = this.isVisible();
        if (visible === (this.stats !== undefined)) return;
        this.stats?.overlay.remove();
        this.stats =
            visible && this.container ? { overlay: new RenderStatsOverlay(this.container), since: 0, frames: 0, renderMs: 0 } : undefined;
    }

    private show(time: number, renderer: WebGLRenderer, camera: PerspectiveCamera): void {
        const stats = this.stats;
        if (!stats || time - stats.since < STATS_INTERVAL_MS) return;
        const { render, memory } = renderer.info;
        stats.overlay.show({
            fps: stats.since === 0 ? 0 : (stats.frames * 1000) / (time - stats.since),
            renderMs: stats.frames > 0 ? stats.renderMs / stats.frames : 0,
            drawCalls: render.calls,
            triangles: render.triangles,
            geometries: memory.geometries,
            textures: memory.textures,
            near: camera.near,
            far: camera.far,
            pixelRatio: renderer.getPixelRatio(),
        });
        stats.since = time;
        stats.frames = 0;
        stats.renderMs = 0;
    }
}
