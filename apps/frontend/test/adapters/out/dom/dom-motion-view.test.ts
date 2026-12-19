// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import { DomMotionView, type MotionQuery } from '@/adapters/out/dom/dom-motion-view';

function systemQuery(matches: boolean): { query: MotionQuery; change: (matches: boolean) => void } {
    let listener: () => void = () => undefined;
    const query = { matches, addEventListener: (_type: string, added: () => void) => void (listener = added) };
    return {
        query: query as unknown as MotionQuery,
        change: (next) => {
            query.matches = next;
            listener();
        },
    };
}

describe('DomMotionView (FR-SET-003)', () => {
    it('follows the system, also when it changes', () => {
        const root = document.createElement('div');
        const { query, change } = systemQuery(false);
        const view = new DomMotionView(root, query, 'system');
        expect(root.dataset.motion).toBe('full');

        change(true);

        expect(root.dataset.motion).toBe('reduced');
        expect(view.reduced).toBe(true);
    });

    it('overrides the system either way', () => {
        const root = document.createElement('div');
        const view = new DomMotionView(root, systemQuery(true).query, 'full');
        expect(root.dataset.motion).toBe('full');

        view.setMotion('reduced');
        expect(root.dataset.motion).toBe('reduced');

        const other = new DomMotionView(root, systemQuery(false).query, 'reduced');
        expect(other.reduced).toBe(true);
    });
});
