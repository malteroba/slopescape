/** A country with a region in it, as far as known. */
export interface CountryRegion {
    /** ISO 3166-1 alpha-2. */
    readonly countryCode: string;
    readonly region?: string;
}

/**
 * Learns from all ski areas in which country a region lies. At borders OpenSkiData combines each country of a ski area
 * with regions of the other one (`Bavaria, Austria`); the combination that is rarer in the whole catalog is the wrong one.
 */
export class RegionCountries {
    private readonly counts = new Map<string, number>();

    add(places: readonly CountryRegion[]): void {
        for (const place of places) {
            if (place.region !== undefined) this.counts.set(keyOf(place), this.count(place) + 1);
        }
    }

    /**
     * The different places of a ski area: first the country and in it the region that the upstream list, which repeats places,
     * names most often. Without wrongly combined ones, and without a bare country
     * where one of its regions is known.
     */
    distinct<T extends CountryRegion>(places: readonly T[]): T[] {
        const isWrong = (place: T): boolean =>
            place.region !== undefined &&
            places.some(
                (other) => other.region === place.region && other.countryCode !== place.countryCode && this.count(other) > this.count(place)
            );
        const kept = places.map((place): T => {
            if (!isWrong(place)) return place;
            const country = { ...place };
            delete (country as { region?: string }).region;
            return country;
        });
        const withRegion = new Set(kept.filter((place) => place.region !== undefined).map((place) => place.countryCode));
        const unique = new Map<string, T>();
        for (const place of kept) {
            if (place.region === undefined && withRegion.has(place.countryCode)) continue;
            if (!unique.has(keyOf(place))) unique.set(keyOf(place), place);
        }
        const mentions = (matches: (place: T) => boolean): number => places.filter(matches).length;
        const ofCountry = (place: T): number => mentions(({ countryCode }) => countryCode === place.countryCode);
        const ofPlace = (place: T): number => mentions((other) => keyOf(other) === keyOf(place));
        // stable: equally frequent ones keep their order
        return [...unique.values()].sort((a, b) => ofCountry(b) - ofCountry(a) || ofPlace(b) - ofPlace(a));
    }

    private count(place: CountryRegion): number {
        return this.counts.get(keyOf(place)) ?? 0;
    }
}

const keyOf = ({ countryCode, region }: CountryRegion): string => `${countryCode}:${region ?? ''}`;
