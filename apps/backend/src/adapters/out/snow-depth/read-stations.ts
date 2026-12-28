import { HttpStatusError } from '@/adapters/out/http/json-client';
import type { SnowMeasurement } from '@/domain/snow-depth';

/** So many failures in a row are an outage: the hundreds of stations left are not tried as well. */
const MAX_FAILURES_IN_A_ROW = 5;
/** The network wants fewer requests from us, or none: asking on could get the server blocked. */
const REFUSALS: ReadonlySet<number | undefined> = new Set([403, 429]);
const NOT_FOUND = 404;

/**
 * Reads networks that have an answer for each station: one station after the other, so that a visitor's few stations need not
 * wait for all those that are being collected. Single stations that fail are left out.
 *
 * @throws the last failure if no station could be read, on an outage, or if the network refuses.
 */
export async function readStations<S>(
    stations: readonly S[],
    read: (station: S) => Promise<readonly SnowMeasurement[]>
): Promise<SnowMeasurement[]> {
    const measurements: SnowMeasurement[] = [];
    let failuresInARow = 0;
    let answers = 0;
    let failure: Error | undefined;
    for (const station of stations) {
        try {
            measurements.push(...(await read(station)));
            answers++;
            failuresInARow = 0;
        } catch (reason) {
            failure = reason instanceof Error ? reason : new Error(String(reason));
            const status = failure instanceof HttpStatusError ? failure.status : undefined;
            // listed, but without a file: the network itself answers
            if (status === NOT_FOUND) failuresInARow = 0;
            else if (REFUSALS.has(status) || ++failuresInARow >= MAX_FAILURES_IN_A_ROW) throw failure;
        }
    }
    if (failure && answers === 0) throw failure;
    return measurements;
}
