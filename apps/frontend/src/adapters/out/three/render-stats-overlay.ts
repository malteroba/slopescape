/** Measurements of the renderer, shown for tuning on a device (FR-SET-007). */
export interface RenderStats {
    /** Frames rendered per second; 0 while the view rests (frames are rendered only on change). */
    fps: number;
    /** Mean CPU time of one `render` call (the GPU works on asynchronously). */
    renderMs: number;
    drawCalls: number;
    triangles: number;
    geometries: number;
    textures: number;
    near: number;
    far: number;
    pixelRatio: number;
}

/** A small text panel with the latest `RenderStats`. */
export class RenderStatsOverlay {
    private readonly element: HTMLElement;

    constructor(container: HTMLElement) {
        this.element = container.ownerDocument.createElement('pre');
        this.element.className = 'render-stats';
        container.appendChild(this.element);
    }

    remove(): void {
        this.element.remove();
    }

    show(stats: RenderStats): void {
        const thousands = (value: number): string => Math.round(value).toLocaleString('en-US');
        this.element.textContent = [
            `fps       ${stats.fps > 0 ? stats.fps.toFixed(0) : 'idle'}`,
            `render    ${stats.renderMs.toFixed(1)} ms`,
            `calls     ${thousands(stats.drawCalls)}`,
            `triangles ${thousands(stats.triangles)}`,
            `geometry  ${stats.geometries}, textures ${stats.textures}`,
            `depth     ${thousands(stats.near)}–${thousands(stats.far)} m`,
            `pixels    ×${stats.pixelRatio}`,
        ].join('\n');
    }
}
