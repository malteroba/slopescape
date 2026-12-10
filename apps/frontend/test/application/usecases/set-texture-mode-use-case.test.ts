import { describe, expect, it } from 'vitest';
import { ViewerState } from '@/application/services/viewer-state';
import { SetTextureModeUseCase } from '@/application/usecases/set-texture-mode-use-case';

describe('SetTextureModeUseCase', () => {
    it('stores the mode and repaints the surface', async () => {
        const state = new ViewerState('aerial');
        let paints = 0;

        await new SetTextureModeUseCase(state, { paint: async () => void paints++ }).execute('slope');

        expect(state.textureMode).toBe('slope');
        expect(paints).toBe(1);
    });

    it('does not repaint when the mode is unchanged', async () => {
        let paints = 0;

        await new SetTextureModeUseCase(new ViewerState('aerial'), { paint: async () => void paints++ }).execute('aerial');

        expect(paints).toBe(0);
    });
});
