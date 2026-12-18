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
     * Makes pixels of the given RGB colour (± `tolerance` per channel) transparent, e.g. the white an orthophoto server
     * delivers outside its coverage; returns whether any visible pixel is left.
     */
    clearColor(rgb: readonly [number, number, number], tolerance = 0): boolean {
        const [r, g, b] = rgb;
        const d = this.data;
        let visible = false;
        for (let i = 0; i < d.length; i += 4) {
            if (Math.abs(d[i]! - r) <= tolerance && Math.abs(d[i + 1]! - g) <= tolerance && Math.abs(d[i + 2]! - b) <= tolerance) {
                d[i + 3] = 0;
            } else if (d[i + 3]! > 0) {
                visible = true;
            }
        }
        return visible;
    }
}
