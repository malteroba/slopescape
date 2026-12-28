import type { SnowDepthsDto, SnowMeasurementDto } from '@slopescape/contracts';
import type { NearbySnowMeasurement, SnowDepths } from '@/domain/snow-depth';

export const toSnowMeasurementDto = ({
    station,
    elevationM,
    distanceKm,
    depthCm,
    measuredAt,
    provider,
}: NearbySnowMeasurement): SnowMeasurementDto => ({
    station,
    elevationM: Math.round(elevationM),
    distanceKm: Math.round(distanceKm * 10) / 10,
    depthCm: Math.round(depthCm),
    measuredAt: measuredAt.toISOString(),
    provider: { ...provider },
});

export const toSnowDepthsDto = ({ mountain, valley }: SnowDepths): SnowDepthsDto => ({
    ...(mountain && { mountain: toSnowMeasurementDto(mountain) }),
    ...(valley && { valley: toSnowMeasurementDto(valley) }),
});
