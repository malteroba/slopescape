import type { GeoPoint } from '@/domain/shared/geo';

export type LeafType = 'broadleaved' | 'needleleaved';

/** A single tree or a row of trees from OSM (FR-FEAT-010); `leafType` and `height` (metres) only if mapped. */
export type Tree = { id: string; leafType?: LeafType; height?: number } & (
    { type: 'tree'; position: GeoPoint } | { type: 'row'; line: readonly GeoPoint[] }
);

export interface Trees {
    trees: Tree[];
    attribution: string;
}
