import { describe, expect, it } from 'vitest';
import { GetAttributionsUseCase } from '@/application/usecases/get-attributions-use-case';

describe('GetAttributionsUseCase', () => {
    it('lists each distinct attribution once, in source order', () => {
        const useCase = new GetAttributionsUseCase([{ attribution: 'B' }, { attribution: 'A' }, { attribution: 'B' }]);

        expect(useCase.execute()).toEqual(['B', 'A']);
    });
});
