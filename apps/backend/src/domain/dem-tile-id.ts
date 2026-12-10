import { BoundingBox } from './bounding-box';

/** A 1° × 1° DEM tile, identified by its south-west integer corner. */
export class DemTileId {
    constructor(
        readonly latFloor: number,
        readonly lonFloor: number
    ) {}

    static coveringBox(bbox: BoundingBox): DemTileId[] {
        const tiles: DemTileId[] = [];
        const lastLat = Math.ceil(bbox.maxLat) - 1;
        const lastLon = Math.ceil(bbox.maxLon) - 1;
        for (let lat = Math.floor(bbox.minLat); lat <= lastLat; lat++) {
            for (let lon = Math.floor(bbox.minLon); lon <= lastLon; lon++) {
                tiles.push(new DemTileId(lat, lon));
            }
        }
        return tiles;
    }

    bounds(): BoundingBox {
        return BoundingBox.create(this.lonFloor, this.latFloor, this.lonFloor + 1, this.latFloor + 1);
    }

    equals(other: DemTileId): boolean {
        return this.latFloor === other.latFloor && this.lonFloor === other.lonFloor;
    }
}
