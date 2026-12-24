import { describe, expect, it } from 'vitest';
import { CallBudget } from '@/adapters/out/http/call-budget';

const MINUTE = 60_000;

describe('CallBudget (NFR-RESIL-002)', () => {
    it('allows calls again once the earlier ones are old enough', () => {
        let now = 0;
        const limits = [
            { calls: 3, perMs: MINUTE },
            { calls: 4, perMs: 60 * MINUTE },
        ];
        const budget = new CallBudget('api', limits, () => now);
        budget.take(2);
        expect(() => budget.take(2)).toThrow('3 calls in 1 min are used up');
        now = MINUTE;
        budget.take(2);
        now = 2 * MINUTE;
        expect(() => budget.take(1)).toThrow('4 calls in 60 min are used up');
        now = 60 * MINUTE;
        budget.take(2);
    });

    it('pauses longer after each refusal in a row', () => {
        let now = 0;
        const budget = new CallBudget('api', [], () => now);
        budget.pause();
        now = MINUTE - 1;
        expect(() => budget.take(1)).toThrow('it answered 429');
        now = MINUTE;
        budget.take(1);
        budget.pause();
        now += MINUTE;
        expect(() => budget.take(1)).toThrow('it answered 429');
        now += MINUTE;
        budget.take(1);
        budget.succeeded();
        budget.pause();
        now += MINUTE;
        budget.take(1);
        budget.pause(10 * MINUTE);
        now += 9 * MINUTE;
        expect(() => budget.take(1)).toThrow('it answered 429');
    });
});
