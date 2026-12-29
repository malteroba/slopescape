// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import { BETA_NOTE, betaLabel, betaTag } from '@/adapters/out/dom/beta-tag';

describe('betaTag (FR-SNOW-005)', () => {
    it('is explained by a tooltip', () => {
        const element = betaTag(document);
        expect(element.querySelector('button')!.textContent).toBe('Beta');
        expect(element.querySelector('[role="tooltip"]')!.textContent).toBe(BETA_NOTE);
    });

    it('follows a name', () => {
        expect(betaLabel(document, 'Snow reliability').textContent).toBe(`Snow reliabilityBeta${BETA_NOTE}`);
    });
});
