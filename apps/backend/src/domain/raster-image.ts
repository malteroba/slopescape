/** Non-premultiplied RGBA image, row-major from the top-left corner. */
export class RasterImage {
    constructor(
        readonly width: number,
        readonly height: number,
        readonly data: Uint8ClampedArray
    ) {
        if (!Number.isInteger(width) || !Number.isInteger(height) || width <= 0 || height <= 0) {
            throw new RangeError(`Invalid image size ${width}×${height}`);
        }
        if (data.length !== width * height * 4) {
            throw new RangeError(`Expected ${width * height * 4} bytes of RGBA data, got ${data.length}`);
        }
    }

    static blank(width: number, height: number): RasterImage {
        return new RasterImage(width, height, new Uint8ClampedArray(width * height * 4));
    }

    /**
     * Makes the areas of the given RGB colour (± `tolerance` per channel) transparent that touch the image edge and
     * cover at least `minArea` pixels, e.g. the white an orthophoto server delivers outside its coverage (snow inside
     * the photo is rarely that uniform over such an area), and also the pixels up to `grow` pixels around them (the
     * JPEG fringe where the imagery ends); returns whether any visible pixel is left.
     */
    clearColor(rgb: readonly [number, number, number], options: { tolerance?: number; grow?: number; minArea?: number } = {}): boolean {
        const { tolerance = 0, grow = 0, minArea = 1 } = options;
        const [r, g, b] = rgb;
        const { width, height, data: d } = this;
        const matches = (p: number): boolean =>
            Math.abs(d[p * 4]! - r) <= tolerance && Math.abs(d[p * 4 + 1]! - g) <= tolerance && Math.abs(d[p * 4 + 2]! - b) <= tolerance;
        // 0 = not visited, 1 = area to clear, 2 = matching but too small or not at the edge
        const state = new Uint8Array(width * height);
        const stack: number[] = [];
        const component: number[] = [];
        const edge = [];
        for (let x = 0; x < width; x++) edge.push(x, (height - 1) * width + x);
        for (let y = 0; y < height; y++) edge.push(y * width, y * width + width - 1);
        for (const start of edge) {
            if (state[start] || !matches(start)) continue;
            component.length = 0;
            state[start] = 2;
            stack.push(start);
            while (stack.length > 0) {
                const p = stack.pop()!;
                component.push(p);
                const x = p % width;
                const neighbours = [x > 0 ? p - 1 : -1, x < width - 1 ? p + 1 : -1, p - width, p + width];
                for (const n of neighbours) {
                    if (n >= 0 && n < state.length && !state[n] && matches(n)) {
                        state[n] = 2;
                        stack.push(n);
                    }
                }
            }
            if (component.length >= minArea) {
                for (const p of component) state[p] = 1;
            }
        }
        const cleared = state.map((v) => (v === 1 ? 1 : 0));
        let visible = false;
        for (let y = 0; y < height; y++) {
            for (let x = 0; x < width; x++) {
                const i = (y * width + x) * 4;
                if (this.near(cleared, x, y, grow)) {
                    d[i + 3] = 0;
                } else if (d[i + 3]! > 0) {
                    visible = true;
                }
            }
        }
        return visible;
    }

    private near(mask: Uint8Array, x: number, y: number, radius: number): boolean {
        const { width, height } = this;
        for (let yy = Math.max(0, y - radius); yy <= Math.min(height - 1, y + radius); yy++) {
            for (let xx = Math.max(0, x - radius); xx <= Math.min(width - 1, x + radius); xx++) {
                if (mask[yy * width + xx]) return true;
            }
        }
        return false;
    }
}
