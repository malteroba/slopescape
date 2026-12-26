import type { GeoPoint } from '@/domain/shared/geo';

/** Country borders as stored in `assets/country-borders.json` (FR-SEARCH-017). */
export interface EncodedBorders {
    /** Steps per degree. */
    readonly scale: number;
    /** Lines of `lon, lat, lon, lat, …` in steps: the first point, then the difference to the previous one. */
    readonly lines: readonly (readonly number[])[];
}

export function decodeBorders({ scale, lines }: EncodedBorders): GeoPoint[][] {
    return lines.map((line) => {
        const points: GeoPoint[] = [];
        let lon = 0;
        let lat = 0;
        for (let i = 0; i + 1 < line.length; i += 2) {
            lon += line[i]!;
            lat += line[i + 1]!;
            points.push({ lon: lon / scale, lat: lat / scale });
        }
        return points;
    });
}
