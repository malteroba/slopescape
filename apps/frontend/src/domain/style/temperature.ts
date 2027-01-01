import { type Rgb, hexToRgb } from '@/domain/shared/color';

/** The colours of the air temperature on the terrain (FR-TEX-008) end here; beyond, the last one stays. */
export const MIN_CELSIUS = -16;
export const MAX_CELSIUS = 8;
/** Every step has one colour, so its edges are lines of equal temperature. */
export const TEMPERATURE_STEP = 2;

/** From 0 °C to the end of the scale, evenly spaced; the jump between both makes the freezing level clear. */
const FROST = [0xdff2fb, 0x9cc8ec, 0x5585cf, 0x2b4596].map(hexToRgb);
const THAW = [0xffecb3, 0xfbc26b, 0xe67845].map(hexToRgb);

/** The colour of the step a temperature lies in: pale yellow to orange above 0 °C, pale to dark blue below. */
export function temperatureColor(celsius: number): Rgb {
    const isFrost = celsius < 0;
    const [ramp, range] = isFrost ? [FROST, -MIN_CELSIUS] : [THAW, MAX_CELSIUS];
    const steps = range / TEMPERATURE_STEP;
    const step = isFrost ? Math.ceil(-celsius / TEMPERATURE_STEP) - 1 : Math.floor(celsius / TEMPERATURE_STEP);
    const at = (Math.min(step, steps - 1) / (steps - 1)) * (ramp.length - 1);
    const lower = Math.min(Math.floor(at), ramp.length - 2);
    const [a, b] = [ramp[lower]!, ramp[lower + 1]!];
    const mix = (channel: 0 | 1 | 2): number => a[channel] + (b[channel] - a[channel]) * (at - lower);
    return [mix(0), mix(1), mix(2)];
}
