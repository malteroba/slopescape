import type { SnowReliabilityDto, SnowSeasonDto, SnowStationDto } from '@slopescape/contracts';
import type { NearbySnowStation, StationSeason } from '@/application/usecases/get-snow-season-use-case';
import type { SnowReliability } from '@/domain/snow-reliability';

const toPercent = (share: number): number => Math.round(share * 100);

export function toSnowReliabilityDto({ snowDays, snowDaysByMonth, elevationM }: SnowReliability): SnowReliabilityDto {
    return {
        snowDaysPercent: toPercent(snowDays),
        monthsPercent: snowDaysByMonth.map(toPercent) as SnowReliabilityDto['monthsPercent'],
        elevationM: Math.round(elevationM),
    };
}

export function toSnowSeasonDto({ season, usual, ...near }: StationSeason): SnowSeasonDto {
    return {
        ...toSnowStationDto(near),
        startsOn: season.startsOn,
        currentCm: season.currentCm.map((depth) => depth ?? null),
        ...(usual && {
            usual: {
                medianCm: usual.depths.map(({ medianCm }) => Math.round(medianCm)),
                lowCm: usual.depths.map(({ lowCm }) => Math.round(lowCm)),
                highCm: usual.depths.map(({ highCm }) => Math.round(highCm)),
                firstWinter: winterName(usual.firstWinter),
                lastWinter: winterName(usual.lastWinter),
                ...(usual.substitute && { substitute: toSnowStationDto(usual.substitute) }),
            },
        }),
    };
}

const toSnowStationDto = ({ station, distanceKm }: NearbySnowStation): SnowStationDto => ({
    station: station.station,
    elevationM: Math.round(station.elevationM),
    distanceKm: Math.round(distanceKm * 10) / 10,
    provider: { ...station.provider },
});

/** `2016/17` for the winter that began in 2016. */
const winterName = (year: number): string => `${year}/${String((year + 1) % 100).padStart(2, '0')}`;
