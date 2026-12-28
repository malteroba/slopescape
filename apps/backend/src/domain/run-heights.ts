import { distanceKm } from './geo-distance';
import type { TrackPoint } from './ski-connections';

const STEP_M = 10;

/** How the length of the runs of a ski area is spread over the elevations (ADR-0054). */
export class RunHeights {
    /** Length in km by elevation in steps of 10 m. */
    private readonly lengths = new Map<number, number>();

    /** Adds a run; parts without elevations do not count. */
    add(lines: readonly (readonly TrackPoint[])[]): void {
        for (const line of lines) {
            for (let i = 1; i < line.length; i++) this.addPart(line[i - 1]!, line[i]!);
        }
    }

    /** The elevation above which the share (0 to 1) of the length lies; `undefined` without runs. */
    elevationExceededBy(share: number): number | undefined {
        const total = [...this.lengths.values()].reduce((sum, length) => sum + length, 0);
        let length = 0;
        for (const step of [...this.lengths.keys()].sort((a, b) => b - a)) {
            length += this.lengths.get(step)!;
            if (length >= total * share) return step * STEP_M;
        }
        return undefined;
    }

    private addPart(from: TrackPoint, to: TrackPoint): void {
        if (from.elevationM === undefined || to.elevationM === undefined) return;
        const climb = to.elevationM - from.elevationM;
        const pieces = Math.max(1, Math.ceil(Math.abs(climb) / STEP_M));
        const length = distanceKm(from, to) / pieces;
        if (length === 0) return;
        for (let i = 0; i < pieces; i++) {
            const step = Math.floor((from.elevationM + (climb * (i + 0.5)) / pieces) / STEP_M);
            this.lengths.set(step, (this.lengths.get(step) ?? 0) + length);
        }
    }
}
