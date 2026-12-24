import { describe, expect, it } from 'vitest';
import type { TextureModeStore } from '@/application/ports/texture-mode-store';
import { ViewerState } from '@/application/services/viewer-state';
import { SetTextureModeUseCase } from '@/application/usecases/set-texture-mode-use-case';
import type { TextureMode } from '@/domain/settings/texture-mode';

class FakeTextureModeStore implements TextureModeStore {
    readonly saved: TextureMode[] = [];
    load(): TextureMode | undefined {
        return this.saved.at(-1);
    }
    save(mode: TextureMode): void {
        this.saved.push(mode);
    }
}

describe('SetTextureModeUseCase', () => {
    it('stores the mode, keeps it (FR-TEX-007) and repaints the surface', async () => {
        const state = new ViewerState('aerial');
        const store = new FakeTextureModeStore();
        let paints = 0;

        await new SetTextureModeUseCase(state, { paint: async () => void paints++ }, store).execute('slope');

        expect(state.textureMode).toBe('slope');
        expect(store.saved).toEqual(['slope']);
        expect(paints).toBe(1);
    });

    it('does nothing when the mode is unchanged', async () => {
        const store = new FakeTextureModeStore();
        let paints = 0;

        await new SetTextureModeUseCase(new ViewerState('aerial'), { paint: async () => void paints++ }, store).execute('aerial');

        expect(paints).toBe(0);
        expect(store.saved).toEqual([]);
    });
});
