import { Color, SRGBColorSpace } from 'three';

/** Converts sRGB vertex colours to the linear space three expects. */
export function toLinear(srgb: Float32Array): Float32Array {
    const color = new Color();
    const linear = new Float32Array(srgb.length);
    for (let i = 0; i < srgb.length; i += 3) {
        color.setRGB(srgb[i]!, srgb[i + 1]!, srgb[i + 2]!, SRGBColorSpace);
        linear.set([color.r, color.g, color.b], i);
    }
    return linear;
}
