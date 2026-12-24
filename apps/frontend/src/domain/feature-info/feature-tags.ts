import type { Poi } from '@/domain/map-data/poi';
import type { FactIcon, FeatureFact, FeatureTag } from './feature-info';

/**
 * The tag of a yes/no property: `yes` when it is there, `no` when it is mapped as missing. Unknown properties have none, nor
 * do missing ones without a `no` text (those whose absence goes without saying, e.g. heated seats).
 */
export function yesNoTag(icon: FactIcon, value: boolean | undefined, yes: string, no?: string): FeatureTag | undefined {
    const label = value === undefined ? undefined : value ? yes : no;
    return label !== undefined ? { icon, label } : undefined;
}

const WHEELCHAIR: Readonly<Record<NonNullable<Poi['wheelchair']>, string>> = {
    yes: 'Wheelchair accessible',
    limited: 'Limited wheelchair access',
    no: 'No wheelchair access',
};

export const wheelchairTag = ({ wheelchair }: Pick<Poi, 'wheelchair'>): FeatureTag | undefined =>
    wheelchair !== undefined ? { icon: 'wheelchair', label: WHEELCHAIR[wheelchair] } : undefined;

/** The `tags` of a `FeatureInfo`: those given, left out without any. */
export function withTags(...candidates: readonly (FeatureTag | undefined)[]): { tags?: FeatureTag[] } {
    const tags = candidates.filter((tag) => tag !== undefined);
    return tags.length > 0 ? { tags } : {};
}

/** Collects the `facts` of a `FeatureInfo`; `add` leaves out those without a value. */
export function factList(): {
    facts: FeatureFact[];
    add: (icon: FactIcon, label: string, value: string | undefined, href?: string) => void;
} {
    const facts: FeatureFact[] = [];
    return {
        facts,
        add: (icon, label, value, href) => {
            if (value !== undefined) facts.push({ icon, label, value, ...(href !== undefined && { href }) });
        },
    };
}
