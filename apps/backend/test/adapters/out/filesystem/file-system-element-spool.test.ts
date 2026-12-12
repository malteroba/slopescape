import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { FileSystemElementSpool } from '@/adapters/out/filesystem/file-system-element-spool';
import type { OsmElement } from '@/domain/osm-element';

const node = (id: number): OsmElement => ({ type: 'node', id, tags: {}, position: [id, id] });

describe('FileSystemElementSpool', () => {
    let root: string;
    let dir: string;

    beforeEach(async () => {
        root = await mkdtemp(join(tmpdir(), 'slopescape-spool-'));
        dir = join(root, 'spool');
    });

    afterEach(() => rm(root, { recursive: true, force: true }));

    it('returns the elements of each bucket in append order, across flushes', async () => {
        const spool = new FileSystemElementSpool(dir, 50);

        for (const id of [1, 2, 3]) await spool.append('h/12/1/2', node(id));
        await spool.append('h/12/1/3', node(4));

        expect(await spool.read('h/12/1/2')).toEqual([node(1), node(2), node(3)]);
        expect(await spool.read('h/12/1/3')).toEqual([node(4)]);
    });

    it('returns nothing for unknown buckets', async () => {
        expect(await new FileSystemElementSpool(dir).read('none')).toEqual([]);
    });

    it('removes all buckets on clear', async () => {
        const spool = new FileSystemElementSpool(dir);
        await spool.append('a', node(1));
        await spool.read('a');

        await spool.clear();

        expect(await spool.read('a')).toEqual([]);
        expect(await readdir(root)).toEqual([]);
    });
});
