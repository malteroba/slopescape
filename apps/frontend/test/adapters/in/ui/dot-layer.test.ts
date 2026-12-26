// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Map as LeafletMap } from 'leaflet';
import { DotLayer } from '@/adapters/in/ui/dot-layer';

describe('DotLayer (FR-SEARCH-017)', () => {
    let dots: { x: number; y: number; radius: number; fill: string }[];
    /** Corners of the stars. */
    let corners: { x: number; y: number; fill: string }[];
    let map: LeafletMap;
    let layer: DotLayer;

    beforeEach(() => {
        dots = [];
        corners = [];
        const ignore = (): void => undefined;
        const context = {
            fillStyle: '',
            setTransform: ignore,
            clearRect: () => {
                dots = [];
                corners = [];
            },
            beginPath: ignore,
            arc(x: number, y: number, radius: number) {
                dots.push({ x: Math.round(x), y: Math.round(y), radius, fill: this.fillStyle });
            },
            lineTo(x: number, y: number) {
                corners.push({ x: Math.round(x), y: Math.round(y), fill: this.fillStyle });
            },
            closePath: ignore,
            fill: ignore,
            stroke: ignore,
        };
        vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(context as unknown as null);
        const container = document.createElement('div');
        Object.defineProperties(container, { clientWidth: { value: 800 }, clientHeight: { value: 600 } });
        map = new LeafletMap(container).setView([0, 0], 7, { animate: false });
        layer = new DotLayer('overlayPane', { fill: 'teal', outline: 'white', favourite: 'orange' }).addTo(map);
        layer.show([
            { location: { lon: 1, lat: 0 }, size: 'small' },
            { location: { lon: 0, lat: 0 }, size: 'large' },
            { location: { lon: -1, lat: 0 }, size: 'selected' },
        ]);
    });

    afterEach(() => {
        map.remove();
        vi.restoreAllMocks();
    });

    it('draws the dots in their order, the last on top', () => {
        expect(dots.map(({ x, y, radius }) => [x, y, radius])).toEqual([
            [491, 300, 3.5],
            [400, 300, 6],
            [309, 300, 8],
        ]);
    });

    it('draws them smaller at a low zoom, except for the selected one', () => {
        map.setView([0, 0], 5, { animate: false });
        expect(dots.map(({ radius }) => radius)).toEqual([3.5 * 0.65, 6 * 0.65, 8]);
    });

    it('leaves out dots outside the visible part', () => {
        map.setView([0, 1], 10, { animate: false });
        expect(dots).toHaveLength(1);
    });

    it('takes new colours', () => {
        layer.setColors({ fill: 'cyan', outline: 'black', favourite: 'gold' });
        expect(dots.map(({ fill }) => fill)).toEqual(['cyan', 'cyan', 'cyan']);
    });

    it('draws a star for a favourite, as large at every zoom (FR-FAV-002)', () => {
        layer.show([{ location: { lon: 0, lat: 0 }, size: 'small', isFavourite: true }]);
        for (const zoom of [7, 4]) {
            map.setView([0, 0], zoom, { animate: false });
            expect(dots).toEqual([]);
            expect(corners).toHaveLength(10);
            expect(corners[0]).toEqual({ x: 400, y: 291, fill: 'orange' });
        }
    });
});
