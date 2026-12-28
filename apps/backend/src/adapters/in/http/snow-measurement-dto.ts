import type { SnowMeasurementDto } from '@slopescape/contracts';
import type { NearbySnowMeasurement } from '@/domain/snow-depth';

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
