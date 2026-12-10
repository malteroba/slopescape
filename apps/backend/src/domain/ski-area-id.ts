export interface SourceReference {
    /** `openstreetmap` or `skimap.org`. */
    readonly type: string;
    /** `relation/6940815`, `way/123` or a Skimap.org number. */
    readonly id: string;
}

const OSM_ID = /^(relation|way)\/(\d+)$/;

/**
 * Stable ski-area ID from upstream source references, in priority order
 * OSM relation → OSM way → Skimap.org (FR-SEARCH-007). Within a kind the smallest number wins,
 * so the ID does not depend on the order of the references.
 */
export function deriveSkiAreaId(sources: readonly SourceReference[]): string | undefined {
    const smallest = (kind: string): string | undefined => {
        const ids = sources
            .filter((s) => s.type === 'openstreetmap')
            .map((s) => OSM_ID.exec(s.id))
            .filter((m) => m?.[1] === kind)
            .map((m) => BigInt(m![2]!));
        return min(ids);
    };
    const relation = smallest('relation');
    if (relation) return `osm-relation-${relation}`;
    const way = smallest('way');
    if (way) return `osm-way-${way}`;
    const skimap = min(sources.filter((s) => s.type === 'skimap.org' && /^\d+$/.test(s.id)).map((s) => BigInt(s.id)));
    return skimap && `skimap-${skimap}`;
}

function min(values: bigint[]): string | undefined {
    if (values.length === 0) return undefined;
    return values.reduce((a, b) => (b < a ? b : a)).toString();
}
