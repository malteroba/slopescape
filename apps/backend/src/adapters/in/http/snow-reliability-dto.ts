import type { SnowReliabilityDto, SnowSeasonDto } from '@slopescape/contracts';
import type { StationSeason } from '@/application/usecases/get-snow-season-use-case';
import type { SnowReliability } from '@/domain/snow-reliability';

const toPercent = (share: number): number => Math.round(share * 100);

export function toSnowReliabilityDto({ snowDays, snowDaysByMonth, elevationM }: SnowReliability): SnowReliabilityDto {
    return {
        snowDaysPercent: toPercent(snowDays),
        monthsPercent: snowDaysByMonth.map(toPercent) as SnowReliabilityDto['monthsPercent'],
        elevationM: Math.round(elevationM),
    };
}

export function toSnowSeasonDto({ season, station, distanceKm }: StationSeason): SnowSeasonDto {
    const { startsOn, usual, currentCm, firstWinter, lastWinter } = season;
    return {
        startsOn,
        usual: {
            medianCm: usual.map(({ medianCm }) => Math.round(medianCm)),
            lowCm: usual.map(({ lowCm }) => Math.round(lowCm)),
            highCm: usual.map(({ highCm }) => Math.round(highCm)),
        },
        currentCm: currentCm.map((depth) => depth ?? null),
        firstWinter: winterName(firstWinter),
        lastWinter: winterName(lastWinter),
        station: station.station,
        elevationM: Math.round(station.elevationM),
        distanceKm: Math.round(distanceKm * 10) / 10,
        provider: { ...station.provider },
    };
}

/** `2016/17` for the winter that began in 2016. */
const winterName = (year: number): string => `${year}/${String((year + 1) % 100).padStart(2, '0')}`;
