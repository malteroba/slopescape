// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Map as LeafletMap } from 'leaflet';
import { BorderLayer } from '@/adapters/in/ui/border-layer';

describe('BorderLayer (FR-SEARCH-017)', () => {
    const drawn = { points: [] as [number, number][], widths: [] as number[], colors: [] as string[] };
    let map: LeafletMap;
    let layer: BorderLayer;

    beforeEach(() => {
        const context = {
            lineWidth: 0,
            strokeStyle: '',
            setTransform: () => undefined,
            clearRect: () => undefined,
            beginPath: () => (drawn.points = []),
            moveTo: (x: number, y: number) => drawn.points.push([Math.round(x), Math.round(y)]),
            lineTo: (x: number, y: number) => drawn.points.push([Math.round(x), Math.round(y)]),
            stroke() {
                drawn.widths.push(this.lineWidth);
                drawn.colors.push(this.strokeStyle);
            },
        };
        vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(context as unknown as null);
        Object.assign(drawn, { points: [], widths: [], colors: [] });
        const container = document.createElement('div');
        Object.defineProperties(container, { clientWidth: { value: 800 }, clientHeight: { value: 600 } });
        map = new LeafletMap(container, { zoomSnap: 0 }).setView([0, 0], 2, { animate: false });
        map.createPane('borders');
        const equator = [
            { lon: 0, lat: 0 },
            { lon: 45, lat: 0 },
        ];
        layer = new BorderLayer([equator], { pane: 'borders', weight: 1.5, opacity: 0.7, color: 'gray' }).addTo(map);
    });

    afterEach(() => {
        map.remove();
        vi.restoreAllMocks();
    });

    it('draws the lines where the map has them', () => {
        // the world is 1024 px wide at zoom 2
        expect(drawn.points).toEqual([
            [400, 300],
            [528, 300],
        ]);
    });

    it('draws anew for each step of a zoom, in the same width', () => {
        const before = drawn.widths.length;
        map.setView([0, 0], 3, { animate: false });
        expect(drawn.points.at(-1)).toEqual([656, 300]);
        map.setView([0, 0], 4, { animate: false });
        expect(drawn.points.at(-1)).toEqual([912, 300]);
        expect(drawn.widths.length).toBeGreaterThanOrEqual(before + 2);
        expect(new Set(drawn.widths)).toEqual(new Set([1.5]));
    });

    it('leaves out lines outside the visible part', () => {
        map.setView([0, -170], 6, { animate: false });
        expect(drawn.points).toEqual([]);
    });

    it('takes a new colour', () => {
        layer.setColor('white');
        expect(drawn.colors.at(-1)).toBe('white');
    });

    it('leaves nothing behind when removed', () => {
        const pane = map.getPane('borders')!;
        expect(pane.children).toHaveLength(2);
        layer.remove();
        expect(pane.children).toHaveLength(0);
    });
});
