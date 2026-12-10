import type { GridSpec } from './grid-spec';

export type NoDataFill = 'zero' | 'nearest';

export class ElevationGrid {
    readonly minElevation: number;
    readonly maxElevation: number;

    constructor(
        readonly spec: GridSpec,
        readonly values: Float32Array,
        readonly noDataFill: NoDataFill
    ) {
        if (values.length !== spec.width * spec.height) {
            throw new Error(`ElevationGrid expects ${spec.width * spec.height} values, got ${values.length}.`);
        }
        let min = Infinity;
        let max = -Infinity;
        for (const v of values) {
            if (Number.isNaN(v)) {
                throw new Error('ElevationGrid must not contain NaN values.');
            }
            min = Math.min(min, v);
            max = Math.max(max, v);
        }
        this.minElevation = min;
        this.maxElevation = max;
    }
}
