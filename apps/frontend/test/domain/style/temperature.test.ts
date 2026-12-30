import { describe, expect, it } from 'vitest';
import { hexToRgb } from '@/domain/shared/color';
import { temperatureColor } from '@/domain/style/temperature';

describe('temperatureColor (FR-TEX-008)', () => {
    it('goes from pale yellow to orange above 0 °C and from pale to dark blue below', () => {
        expect(temperatureColor(0)).toEqual(hexToRgb(0xffecb3));
        expect(temperatureColor(7)).toEqual(hexToRgb(0xe67845));
        expect(temperatureColor(-0.1)).toEqual(hexToRgb(0xdff2fb));
        expect(temperatureColor(-15)).toEqual(hexToRgb(0x2b4596));
    });

    it('has one colour for every two degrees, and keeps the last one beyond the scale', () => {
        expect(temperatureColor(3.9)).toEqual(temperatureColor(2));
        expect(temperatureColor(4)).not.toEqual(temperatureColor(3.9));
        expect(temperatureColor(-2.1)).not.toEqual(temperatureColor(-1.9));
        expect(temperatureColor(30)).toEqual(temperatureColor(7));
        expect(temperatureColor(-40)).toEqual(temperatureColor(-15));
    });
});
