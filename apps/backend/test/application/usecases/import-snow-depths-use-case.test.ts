import { describe, expect, it } from 'vitest';
import type { SnowDepthArchive } from '@/application/ports/snow-depth-archive';
import { SkiAreaIndex } from '@/application/services/ski-area-index';
import { ImportSnowDepthsUseCase } from '@/application/usecases/import-snow-depths-use-case';
import { CatalogNotReadyError } from '@/domain/errors';
import type { SnowMeasurement } from '@/domain/snow-depth';
import { FakeLogger } from '~/fakes/fake-logger';
import { FakeSnowDepthStore, NOW, measurement } from '~/fakes/fake-weather';
import { skiArea } from '~/fakes/ski-area-fixtures';

const FROM = new Date('2016-08-01T00:00:00Z');
const DAY_MS = 24 * 60 * 60 * 1000;

class FakeArchive implements SnowDepthArchive {
    readonly asked: Date[] = [];
    hasOnlyEditions = false;
    isSparse = false;
    error: Error | undefined;
    checks = 0;
    readEdition?: () => Promise<string>;

    constructor(
        readonly id: string,
        private readonly parts: SnowMeasurement[][]
    ) {}

    /** The archive names its edition from now on. */
    publish(edition: string): void {
        this.readEdition = (): Promise<string> => {
            this.checks++;
            return Promise.resolve(edition);
        };
    }

    async *read(area: Parameters<SnowDepthArchive['read']>[0], from: Date): AsyncGenerator<SnowMeasurement[]> {
        this.asked.push(from);
        for (const part of this.parts) yield part.filter(({ location }) => area.contains(location));
        if (this.error) throw this.error;
    }
}

function setup(...archives: FakeArchive[]): { store: FakeSnowDepthStore; useCase: ImportSnowDepthsUseCase; clock: { now: number } } {
    const index = new SkiAreaIndex();
    index.replace({ version: 'v1', importedAt: NOW, areas: [skiArea({ name: 'Damüls' })] });
    const store = new FakeSnowDepthStore();
    const clock = { now: NOW.getTime() };
    return { store, clock, useCase: new ImportSnowDepthsUseCase(index, archives, store, new FakeLogger(), () => clock.now) };
}

describe('ImportSnowDepthsUseCase (ADR-0055)', () => {
    it('adds the possible values of the stations around the ski areas since ten winters', async () => {
        const archive = new FakeArchive('one', [
            [measurement(), measurement({ stationId: 'far', location: { lon: 16, lat: 48 } })],
            [measurement({ depthCm: 90 }), measurement({ stationId: '2', depthCm: -5 })],
        ]);
        const { store, useCase } = setup(archive);
        await useCase.execute();

        expect(archive.asked).toEqual([FROM]);
        expect(store.findLatest('one').map(({ depthCm }) => depthCm)).toEqual([85, 90]);
        // the server still reads the current values
        expect(store.collectedAt('one')).toBeUndefined();
    });

    it('takes stations farther away from a sparse network', async () => {
        const { lon, lat } = measurement().location;
        const farther = measurement({ stationId: 'farther', location: { lon, lat: lat + 0.5 } });
        const usual = new FakeArchive('usual', [[farther]]);
        const sparse = new FakeArchive('sparse', [[farther]]);
        sparse.isSparse = true;
        const { store, useCase } = setup(usual, sparse);
        await useCase.execute();
        expect(store.findLatest('usual')).toHaveLength(0);
        expect(store.findLatest('sparse')).toHaveLength(1);
    });

    it('stores more values than are written at once', async () => {
        const days = Array.from({ length: 1201 }, (_, i) => measurement({ measuredAt: new Date(NOW.getTime() - i * DAY_MS) }));
        const { store, useCase } = setup(new FakeArchive('one', [days]));
        await useCase.execute();
        expect(store.findLatest('one')).toHaveLength(1201);
    });

    it('imports each archive only once in a winter', async () => {
        const one = new FakeArchive('one', []);
        const two = new FakeArchive('two', []);
        const { store, useCase } = setup(one, two);
        store.markImported('one', { from: FROM, importedAt: NOW, edition: undefined });
        await useCase.execute();
        await useCase.execute();
        expect(one.asked).toHaveLength(0);
        expect(two.asked).toHaveLength(1);
    });

    it('imports again if older winters are needed than were imported', async () => {
        const archive = new FakeArchive('one', []);
        const { store, useCase } = setup(archive);
        store.markImported('one', { from: new Date('2020-08-01T00:00:00Z'), importedAt: NOW, edition: undefined });
        await useCase.execute();
        expect(archive.asked).toHaveLength(1);
    });

    it('imports all winters again once another one has ended', async () => {
        const archive = new FakeArchive('one', []);
        const { clock, useCase } = setup(archive);
        await useCase.execute();
        clock.now = Date.parse('2027-07-31T23:00:00Z');
        await useCase.execute();
        expect(archive.asked).toHaveLength(1);
        clock.now = Date.parse('2027-08-01T00:00:00Z');
        await useCase.execute();
        await useCase.execute();
        expect(archive.asked).toEqual([FROM, new Date('2017-08-01T00:00:00Z')]);
    });

    it('compares the edition every 30 days and imports only a new one', async () => {
        const archive = new FakeArchive('one', []);
        archive.publish('2023');
        const { store, clock, useCase } = setup(archive);
        await useCase.execute();
        clock.now += 30 * DAY_MS - 1;
        await useCase.execute();
        expect(archive.checks).toBe(1);

        clock.now += 1;
        await useCase.execute();
        await useCase.execute();
        expect(archive.checks).toBe(2);
        expect(archive.asked).toHaveLength(1);

        archive.publish('2024');
        clock.now += 30 * DAY_MS;
        await useCase.execute();
        expect(archive.asked).toHaveLength(2);
        expect(store.archiveImport('one')?.edition).toBe('2024');
    });

    it('does not import an archive again after a winter if values come only with an edition', async () => {
        const archive = new FakeArchive('one', []);
        archive.hasOnlyEditions = true;
        archive.publish('2023');
        const { clock, useCase } = setup(archive);
        await useCase.execute();
        clock.now = Date.parse('2027-08-01T00:00:00Z');
        await useCase.execute();
        expect(archive.checks).toBe(2);
        expect(archive.asked).toHaveLength(1);
    });

    it('tries again after a day if the edition cannot be read, and keeps the former import', async () => {
        const archive = new FakeArchive('one', []);
        archive.publish('2023');
        const { store, clock, useCase } = setup(archive);
        await useCase.execute();
        let attempts = 0;
        archive.readEdition = (): Promise<string> => {
            attempts++;
            return Promise.reject(new Error('down'));
        };
        clock.now += 30 * DAY_MS;
        await useCase.execute();
        await useCase.execute();
        expect(attempts).toBe(1);
        expect(store.archiveImport('one')?.edition).toBe('2023');
        clock.now += DAY_MS;
        await useCase.execute();
        expect(attempts).toBe(2);
        expect(archive.asked).toHaveLength(1);
    });

    it('keeps what was read before a failure, goes on with the next archive and tries again after a day', async () => {
        const broken = new FakeArchive('broken', [[measurement()]]);
        broken.error = new Error('down');
        const other = new FakeArchive('other', []);
        const { store, clock, useCase } = setup(broken, other);
        await useCase.execute();
        expect(store.findLatest('broken')).toHaveLength(1);
        expect(store.archiveImport('broken')).toBeUndefined();
        expect(store.archiveImport('other')?.from).toEqual(FROM);

        clock.now += DAY_MS - 1;
        await useCase.execute();
        expect(broken.asked).toHaveLength(1);
        clock.now += 1;
        await useCase.execute();
        expect(broken.asked).toHaveLength(2);
    });

    it('needs the ski areas', async () => {
        const useCase = new ImportSnowDepthsUseCase(new SkiAreaIndex(), [], new FakeSnowDepthStore(), new FakeLogger());
        await expect(useCase.execute()).rejects.toThrow(CatalogNotReadyError);
    });
});
