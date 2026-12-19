import { describe, expect, it } from 'vitest';
import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { FileSystemLegalPageStore } from '@/adapters/out/filesystem/file-system-legal-page-store';

describe('FileSystemLegalPageStore (ADR-0034)', () => {
    it('reads <id>.md and treats missing or empty files as no page', async () => {
        const dir = await mkdtemp(path.join(tmpdir(), 'legal-'));
        await writeFile(path.join(dir, 'legal-notice.md'), '# Impressum\n');
        await writeFile(path.join(dir, 'privacy.md'), '  \n');
        const store = new FileSystemLegalPageStore(dir);

        expect(await store.read('legal-notice')).toBe('# Impressum\n');
        expect(await store.read('privacy')).toBeUndefined();
    });

    it('has no pages when the directory does not exist', async () => {
        const store = new FileSystemLegalPageStore(path.join(tmpdir(), 'slopescape-no-such-dir'));

        expect(await store.read('legal-notice')).toBeUndefined();
    });
});
