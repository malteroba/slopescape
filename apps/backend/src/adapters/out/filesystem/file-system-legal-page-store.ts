import { readFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import type { LegalPageStore } from '@/application/ports/legal-page-store';
import type { LegalPageId } from '@/domain/legal-page';

/**
 * Reads `<id>.md` (`legal-notice.md`, `privacy.md`) from the operator's directory, e.g. `/data/legal` in the Docker
 * volume (ADR-0034). Read on every request, so edits apply without a restart; a missing or empty file is no page.
 */
export class FileSystemLegalPageStore implements LegalPageStore {
    private readonly dir: string;

    constructor(dir: string) {
        this.dir = resolve(dir);
    }

    async read(id: LegalPageId): Promise<string | undefined> {
        try {
            const text = await readFile(join(this.dir, `${id}.md`), 'utf8');
            return text.trim() === '' ? undefined : text;
        } catch (error) {
            if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
            throw error;
        }
    }
}
