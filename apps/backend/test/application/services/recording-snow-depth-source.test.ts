import { describe, expect, it } from 'vitest';
import type { SnowDepthStore } from '@/application/ports/snow-depth-store';
import { RecordingSnowDepthSource } from '@/application/services/recording-snow-depth-source';
import { BoundingBox } from '@/domain/bounding-box';
import type { SnowMeasurement } from '@/domain/snow-depth';
import { FakeLogger } from '~/fakes/fake-logger';
import { FakeSnowDepthSource, NOW, measurement } from '~/fakes/fake-weather';

const BOX = BoundingBox.create(9, 47, 10, 48);
const recording = (store: Pick<SnowDepthStore, 'save'>, ...answer: SnowMeasurement[]): RecordingSnowDepthSource =>
    new RecordingSnowDepthSource(new FakeSnowDepthSource('one', answer), store, new FakeLogger(), () => NOW.getTime());

describe('RecordingSnowDepthSource (ADR-0055)', () => {
    it('stores what it reads, but no impossible values', async () => {
        const saved: [string, string[]][] = [];
        const store: Pick<SnowDepthStore, 'save'> = {
            save: (network, found) => void saved.push([network, found.map(({ station }) => station)]),
        };
        const answer = [
            measurement({ station: 'good' }),
            measurement({ station: 'negative', depthCm: -1 }),
            measurement({ station: 'too deep', depthCm: 4000 }),
            measurement({ station: 'future', measuredAt: new Date('2026-12-25T12:00:00Z') }),
        ];

        expect(await recording(store, ...answer).readLatest(BOX)).toEqual(answer);
        expect(saved).toEqual([['one', ['good']]]);
    });

    it('still answers if the values cannot be stored', async () => {
        const store: Pick<SnowDepthStore, 'save'> = {
            save: () => {
                throw new Error('disk full');
            },
        };
        expect(await recording(store, measurement()).readLatest(BOX)).toHaveLength(1);
    });
});
