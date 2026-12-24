import { type HexColor, hexToRgb } from '@/domain/shared/color';
import type { Vec3 } from '@/domain/shared/geo';

/** Line segments of one width and opacity, ready for the renderer. */
export interface FeatureLayer {
    /** Line width in CSS pixels, independent of the zoom. */
    width: number;
    /** 0–1. */
    opacity: number;
    /** Start and end point of every segment, xyz in the local frame of the terrain. */
    positions: Float32Array;
    /** sRGB colour of every point, rgb in 0–1. */
    colors: Float32Array;
    /** Hidden while the camera is farther than this from its target (metres), e.g. zoomed out to an overview. */
    maxViewDistance?: number;
}

export class SegmentBuilder {
    private readonly positions: number[] = [];
    private readonly colors: number[] = [];

    constructor(
        private readonly width: number,
        private readonly opacity = 1
    ) {}

    addPolyline(points: readonly Vec3[], color: HexColor): void {
        for (let i = 1; i < points.length; i++) this.addSegment(points[i - 1]!, points[i]!, color);
    }

    addSegment(a: Vec3, b: Vec3, color: HexColor): void {
        const rgb = hexToRgb(color);
        this.positions.push(a.x, a.y, a.z, b.x, b.y, b.z);
        this.colors.push(...rgb, ...rgb);
    }

    build(): FeatureLayer {
        return {
            width: this.width,
            opacity: this.opacity,
            positions: Float32Array.from(this.positions),
            colors: Float32Array.from(this.colors),
        };
    }
}
