import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Scene } from 'three';
import { FeatureHighlights } from '@/adapters/out/three/feature-highlights';
import { liftTarget } from './three-fixtures';

const size = { clientWidth: 800, clientHeight: 600 };
const line = [
    { x: 0, y: 0, z: 0 },
    { x: 100, y: 0, z: 0 },
];
const growing = liftTarget('stop', line, { growFrom: { x: 50, y: 0, z: 0 } });

describe('FeatureHighlights', () => {
    beforeEach(() => vi.useFakeTimers({ now: 0, toFake: ['performance'] }));
    afterEach(() => vi.useRealTimers());

    it('draws a halo with the core on top and takes both away again', () => {
        const scene = new Scene();
        const highlights = new FeatureHighlights(scene, size, () => false);

        const highlight = highlights.add(liftTarget('lift', line), [], 1, true);

        expect(scene.children).toEqual(highlight);
        expect(highlight.map((part) => part.material.linewidth)).toEqual([9, 4]);
        expect(highlight[1]!.renderOrder).toBeGreaterThan(highlight[0]!.renderOrder);
        // nothing to grow without a `growFrom` point
        expect(highlights.grow(0)).toBe(false);

        highlights.remove(highlight);
        expect(scene.children).toHaveLength(0);
    });

    it('grows a highlight from its point to its full size', () => {
        const highlights = new FeatureHighlights(new Scene(), size, () => false);
        const [halo] = highlights.add(growing, [], 1, true);

        expect(halo!.scale.x).toBe(0);
        expect(halo!.position.x).toBe(50);
        expect(highlights.grow(100)).toBe(true);
        expect(halo!.scale.x).toBeGreaterThan(0.5);
        expect(highlights.grow(250)).toBe(true);
        expect(halo!.scale.x).toBe(1);
        expect(halo!.position.x).toBe(0);
        expect(highlights.grow(266)).toBe(false);
    });

    it('shows it in full size at once with reduced motion or without animation', () => {
        const still = new FeatureHighlights(new Scene(), size, () => true);
        expect(still.add(growing, [], 1, true)[0]!.scale.x).toBe(1);

        const animated = new FeatureHighlights(new Scene(), size, () => false);
        expect(animated.add(growing, [], 1, false)[0]!.scale.x).toBe(1);
    });

    it('adapts the lines to a new canvas size', () => {
        const container = { ...size };
        const highlights = new FeatureHighlights(new Scene(), container, () => false);
        const [halo] = highlights.add(liftTarget('lift', line), [], 1, false);

        container.clientWidth = 400;
        highlights.resize();

        expect(halo!.material.resolution.toArray()).toEqual([400, 600]);
    });
});
