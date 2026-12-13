import { describe, expect, it } from 'vitest';
import { ElapsedTimeLogger } from '@/adapters/out/logging/elapsed-time-logger';
import { FakeLogger } from '~/fakes/fake-logger';

describe('ElapsedTimeLogger', () => {
    it('prefixes messages with minutes and seconds since its creation and keeps the fields', () => {
        const inner = new FakeLogger();
        let now = 1_000_000;
        const log = new ElapsedTimeLogger(inner, () => now);

        log.info('start', { step: 1 });
        now += 754_900;
        log.warn('later');

        expect(inner.entries).toEqual([
            { level: 'info', message: '[0:00] start', fields: { step: 1 } },
            { level: 'warn', message: '[12:34] later', fields: undefined },
        ]);
    });
});
