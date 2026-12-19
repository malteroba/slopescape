import { describe, expect, it } from 'vitest';
import { FollowProfileUseCase } from '@/application/usecases/follow-profile-use-case';
import { FakeSceneRenderer } from '~/fakes/fake-ports';

describe('FollowProfileUseCase (FR-FEAT-021)', () => {
    it('moves the flag to the place read', () => {
        const renderer = new FakeSceneRenderer();

        new FollowProfileUseCase(renderer).execute(1200);

        expect(renderer.flagDistances).toEqual([1200]);
    });
});
