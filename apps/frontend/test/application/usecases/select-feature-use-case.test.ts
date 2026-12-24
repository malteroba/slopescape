import { describe, expect, it } from 'vitest';
import type { FeatureDetailsView } from '@/application/ports/feature-details-view';
import { SelectFeatureUseCase } from '@/application/usecases/select-feature-use-case';
import type { FeatureInfo } from '@/domain/feature-info/feature-info';

const info: FeatureInfo = {
    kind: 'lift',
    icon: 'lift',
    title: 'Uga',
    subtitle: 'Chair lift',
    category: 'Chair lift',
    colors: [0x222222],
    facts: [],
};

function setup(): { calls: string[]; useCase: SelectFeatureUseCase } {
    const calls: string[] = [];
    const details: FeatureDetailsView = {
        show: (shown, distanceM) => calls.push(`show ${shown.title}${distanceM !== undefined ? ` at ${distanceM}` : ''}`),
        hide: () => calls.push('hide'),
        showBusLine: (shown, lineId) => calls.push(`line ${lineId} ${shown.title}`),
    };
    const renderer = { clearFeatureSelection: (): void => void calls.push('clear selection') };
    return { calls, useCase: new SelectFeatureUseCase({ renderer, details }) };
}

describe('SelectFeatureUseCase (FR-FEAT-008)', () => {
    it('shows the details of the selected feature', () => {
        const { calls, useCase } = setup();

        useCase.execute(info);

        expect(calls).toEqual(['show Uga']);
    });

    it('passes on where a run was selected (FR-FEAT-021)', () => {
        const { calls, useCase } = setup();

        useCase.execute(info, 1200);

        expect(calls).toEqual(['show Uga at 1200']);
    });

    it('hides the details and clears the highlight when nothing is selected', () => {
        const { calls, useCase } = setup();

        useCase.execute(undefined);

        expect(calls).toEqual(['hide', 'clear selection']);
    });
});
