import type { BoundingBox } from './bounding-box';
import { parseHeight } from './buildings';
import type { MapLayerDefinition } from './map-layer';
import { type LonLat, type OsmElement, type OsmTags, osmElementId } from './osm-element';
import { clipLine } from './osm-geometry';

export const LEAF_TYPES = ['broadleaved', 'needleleaved'] as const;
export type LeafType = (typeof LEAF_TYPES)[number];

/** A single tree or a row of trees from OSM (FR-FEAT-010); `leafType` and `height` only if mapped. */
export type Tree = { id: string; leafType?: LeafType; height?: number } & (
    | { type: 'tree'; position: LonLat }
    | {
          type: 'row';
          /** Clipped to the box; a row leaving and re-entering it yields one tree row per piece. */
          line: LonLat[];
      }
);

/** OSM `leaf_type`; `mixed`, `leafless` and unknown values count as unknown. */
export function parseLeafType(value: string | undefined): LeafType | undefined {
    return (LEAF_TYPES as readonly string[]).includes(value ?? '') ? (value as LeafType) : undefined;
}

/** Single trees (`natural=tree`) and tree rows (`natural=tree_row`) in the box. */
export const TREES_LAYER: MapLayerDefinition<Tree> = {
    id: 'trees',
    version: 1,
    selectors: [
        { types: ['node'], key: 'natural', value: 'tree' },
        { types: ['way'], key: 'natural', value: 'tree_row' },
    ],
    toFeatures: treesFrom,
};

function treesFrom(elements: readonly OsmElement[], bbox: BoundingBox): Tree[] {
    const trees: Tree[] = [];
    for (const element of elements) {
        const id = osmElementId(element);
        const details = treeDetails(element.tags);
        if (element.type === 'node' && element.tags.natural === 'tree') {
            const [lon, lat] = element.position;
            if (bbox.contains({ lon, lat })) trees.push({ id, type: 'tree', position: element.position, ...details });
        } else if (element.type === 'way' && element.tags.natural === 'tree_row') {
            for (const line of clipLine(element.geometry, bbox)) trees.push({ id, type: 'row', line, ...details });
        }
    }
    return trees;
}

function treeDetails(tags: OsmTags): { leafType?: LeafType; height?: number } {
    const leafType = parseLeafType(tags.leaf_type);
    const height = parseHeight(tags.height);
    return { ...(leafType !== undefined && { leafType }), ...(height !== undefined && { height }) };
}
