import { type MapTileId, mapTileKey } from './map-tile-id';

abstract class DomainError extends Error {
    protected constructor(message: string) {
        super(message);
        this.name = new.target.name;
    }
}

export class InvalidBoundingBoxError extends DomainError {
    constructor(message: string) {
        super(message);
    }
}

export class RegionTooLargeError extends DomainError {
    constructor(
        readonly areaKm2: number,
        readonly maxAreaKm2: number
    ) {
        super(`Region area ${Math.round(areaKm2)} km² exceeds limit of ${maxAreaKm2} km².`);
    }
}

export class ElevationDataUnavailableError extends DomainError {
    constructor(message: string) {
        super(message);
    }
}

export class TextureUnavailableError extends DomainError {
    constructor(message: string) {
        super(message);
    }
}

export class LayerUnavailableError extends DomainError {
    constructor(message: string) {
        super(message);
    }
}

export class WeatherUnavailableError extends DomainError {
    constructor(message: string) {
        super(message);
    }
}

export class SkiAreaNotFoundError extends DomainError {
    constructor(readonly skiAreaId: string) {
        super(`Ski area ${skiAreaId} not found.`);
    }
}

export class MapTileNotFoundError extends DomainError {
    constructor(tile: MapTileId) {
        super(`Map tile ${mapTileKey(tile)} not found.`);
    }
}

export class CatalogNotReadyError extends DomainError {
    constructor() {
        super('The ski-area catalog has not been imported yet.');
    }
}

export class SnowRatingsNotReadyError extends DomainError {
    constructor() {
        super('The past winters have not been evaluated yet.');
    }
}
