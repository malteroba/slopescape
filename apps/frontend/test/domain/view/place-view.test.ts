import { describe, expect, it } from 'vitest';
import { arrivalStart, placeView, viewBetween } from '@/domain/view/place-view';
import type { ViewState } from '@/domain/view/view-state';

const from = (y: number, z: number): ViewState => ({ cameraPosition: { x: 0, y, z }, target: { x: 0, y: 0, z: 0 } });
const PLACE = { x: 500, y: 1800, z: -700 };
const distance = ({ cameraPosition: c, target: t }: ViewState): number => Math.hypot(c.x - t.x, c.y - t.y, c.z - t.z);

describe('placeView (FR-SEARCH-023)', () => {
    it('comes near enough from the same side and angle', () => {
        const view = placeView(from(10_000, 10_000), PLACE, 0);

        expect(view.target).toEqual(PLACE);
        expect(distance(view)).toBeCloseTo(2000);
        expect(view.cameraPosition.x).toBeCloseTo(500);
        expect(view.cameraPosition.y - PLACE.y).toBeCloseTo(view.cameraPosition.z - PLACE.z);
    });

    it('stays as near as it is, but far enough for a long run', () => {
        expect(distance(placeView(from(500, 500), PLACE, 0))).toBeCloseTo(Math.hypot(500, 500));
        expect(distance(placeView(from(500, 500), PLACE, 5000))).toBeCloseTo(6000);
        expect(distance(placeView(from(30_000, 30_000), PLACE, 5000))).toBeCloseTo(10_000);
    });

    it('looks down steeply enough to see over the mountains, also from straight above', () => {
        const flat = placeView(from(0, 1500), PLACE, 0);
        expect((flat.cameraPosition.y - PLACE.y) / distance(flat)).toBeCloseTo(Math.sin((35 * Math.PI) / 180));

        const above = placeView(from(1500, 0), PLACE, 0);
        expect(above.cameraPosition.y - PLACE.y).toBeCloseTo(1500);
    });
});

describe('arrivalStart (FR-CAM-011)', () => {
    it('looks at the same place in the same direction, from farther away', () => {
        const view: ViewState = { cameraPosition: { ...PLACE, y: 2800, z: 300 }, target: PLACE };
        const start = arrivalStart(view);

        expect(start.target).toEqual(PLACE);
        expect(distance(start)).toBeCloseTo(1.2 * distance(view));
        expect(start.cameraPosition.y - PLACE.y).toBeCloseTo(1.2 * 1000);
        expect(start.cameraPosition.x).toBeCloseTo(PLACE.x);
        expect(start.cameraPosition.z - PLACE.z).toBeCloseTo(1.2 * 1000);
    });
});

describe('viewBetween', () => {
    it('leads from one view to the other', () => {
        const [a, b] = [from(1000, 1000), from(3000, 2000)];
        expect(viewBetween(a, b, 0)).toEqual(a);
        expect(viewBetween(a, b, 1)).toEqual(b);
        expect(viewBetween(a, b, 0.5).cameraPosition.y).toBeCloseTo(2000);
    });
});
