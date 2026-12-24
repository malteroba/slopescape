import { describe, expect, it } from 'vitest';
import { withTags, yesNoTag } from '@/domain/feature-info/feature-tags';

describe('yesNoTag (FR-FEAT-008)', () => {
    it('names what is there and what is mapped as missing', () => {
        expect(yesNoTag('bench', true, 'Bench', 'No bench')).toEqual({ icon: 'bench', label: 'Bench' });
        expect(yesNoTag('bench', false, 'Bench', 'No bench')).toEqual({ icon: 'bench', label: 'No bench' });
    });

    it('has no tag for an unknown property or a missing one without a text', () => {
        expect(yesNoTag('bench', undefined, 'Bench', 'No bench')).toBeUndefined();
        expect(yesNoTag('heating', false, 'Heated seats')).toBeUndefined();
    });
});

describe('withTags', () => {
    it('keeps the tags there are, in order, and leaves them out without any', () => {
        const bench = { icon: 'bench', label: 'Bench' } as const;
        const lit = { icon: 'lit', label: 'Lit' } as const;

        expect(withTags(bench, undefined, lit)).toEqual({ tags: [bench, lit] });
        expect(withTags(undefined)).toEqual({});
    });
});
