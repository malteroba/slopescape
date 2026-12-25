import { describe, expect, it } from 'vitest';
import { ShowCompassUseCase } from '@/application/usecases/show-compass-use-case';

describe('ShowCompassUseCase (FR-CAM-010)', () => {
    it('shows the heading of the view, and nothing without a terrain', () => {
        const calls: (number | 'hide')[] = [];
        const useCase = new ShowCompassUseCase({
            showHeading: (degrees) => void calls.push(degrees),
            hide: () => void calls.push('hide'),
        });

        useCase.execute({ cameraPosition: { x: 0, y: 100, z: 0 }, target: { x: 100, y: 0, z: 0 } });
        useCase.execute(undefined);

        expect(calls).toEqual([90, 'hide']);
    });
});
