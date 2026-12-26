export const TERRAIN_CONTENT_TYPE = 'application/vnd.slopescape.terrain';
export const TERRAIN_FORMAT_VERSION = 2;
/** Heights are sent as multiples of this many metres (ADR-0047); the elevation sources are not more precise. */
export const TERRAIN_HEIGHT_STEP = 0.1;

const MAGIC = 'SKTR';
const PREAMBLE_BYTES = 12;

export interface BBoxDto {
    minLon: number;
    minLat: number;
    maxLon: number;
    maxLat: number;
}

export interface TerrainHeaderDto {
    bbox: BBoxDto;
    width: number;
    height: number;
    sampleLocation: 'cell-center';
    /** Metres; the heights are counted from here. */
    minElevation: number;
    maxElevation: number;
    /** Metres between two consecutive height values. */
    heightStep: number;
    /** Height reference of the source, e.g. `EGM2008` (GLO-30) or `national height systems` (Mapterhorn). */
    verticalDatum: string;
    noDataFill: 'zero' | 'nearest';
    /** The one elevation source of the whole grid, `mapterhorn` or `copernicus-glo30`. */
    source: string;
    attribution: string;
}

export interface DecodedTerrain {
    header: TerrainHeaderDto;
    values: Float32Array;
}

export class TerrainFormatError extends Error {
    constructor(message: string) {
        super(message);
        this.name = 'TerrainFormatError';
    }
}

/** What the encoder needs to know; it adds the height step itself. */
export type TerrainMetadata = Omit<TerrainHeaderDto, 'heightStep'>;

const MAX_STEPS = 0xffff;

/**
 * Heights in steps above the lowest one, each as the difference to the value predicted from its western, northern and
 * north-western neighbours, first all low bytes, then all high bytes: slopes become runs of small numbers, which gzip
 * and brotli compress well (ADR-0047).
 */
export function encodeTerrain(metadata: TerrainMetadata, values: Float32Array): ArrayBuffer {
    const { width, height, minElevation } = metadata;
    const count = width * height;
    if (values.length !== count) {
        throw new TerrainFormatError(`Expected ${count} values, got ${values.length}`);
    }
    const header: TerrainHeaderDto = { ...metadata, heightStep: TERRAIN_HEIGHT_STEP };
    const json = new TextEncoder().encode(JSON.stringify(header));
    const dataOffset = PREAMBLE_BYTES + json.byteLength;
    const buffer = new ArrayBuffer(dataOffset + count * 2);
    const view = new DataView(buffer);

    for (let i = 0; i < MAGIC.length; i++) {
        view.setUint8(i, MAGIC.charCodeAt(i));
    }
    view.setUint16(4, TERRAIN_FORMAT_VERSION, true);
    view.setUint16(6, 0, true);
    view.setUint32(8, json.byteLength, true);
    new Uint8Array(buffer, PREAMBLE_BYTES, json.byteLength).set(json);

    const steps = new Uint16Array(count);
    const low = new Uint8Array(buffer, dataOffset, count);
    const high = new Uint8Array(buffer, dataOffset + count, count);
    for (let i = 0; i < count; i++) {
        const step = Math.round((values[i]! - minElevation) / TERRAIN_HEIGHT_STEP);
        if (!(step >= 0 && step <= MAX_STEPS)) {
            throw new TerrainFormatError(`Height ${values[i]} cannot be encoded above ${minElevation}`);
        }
        steps[i] = step;
        const residual = toZigzag(step - predict(steps, i, width));
        low[i] = residual;
        high[i] = residual >>> 8;
    }
    return buffer;
}

export function decodeTerrain(buffer: ArrayBuffer): DecodedTerrain {
    if (buffer.byteLength < PREAMBLE_BYTES) {
        throw new TerrainFormatError('Buffer too small');
    }
    const view = new DataView(buffer);
    const magic = String.fromCharCode(view.getUint8(0), view.getUint8(1), view.getUint8(2), view.getUint8(3));
    if (magic !== MAGIC) {
        throw new TerrainFormatError(`Invalid magic "${magic}"`);
    }
    const version = view.getUint16(4, true);
    if (version !== TERRAIN_FORMAT_VERSION) {
        throw new TerrainFormatError(`Unsupported terrain format version ${version}`);
    }
    const jsonLength = view.getUint32(8, true);
    if (buffer.byteLength < PREAMBLE_BYTES + jsonLength) {
        throw new TerrainFormatError('Buffer truncated');
    }
    const header = JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, PREAMBLE_BYTES, jsonLength))) as TerrainHeaderDto;
    const { width, height, minElevation, heightStep } = header;
    const dataOffset = PREAMBLE_BYTES + jsonLength;
    const count = width * height;
    if (buffer.byteLength < dataOffset + count * 2) {
        throw new TerrainFormatError('Buffer truncated');
    }
    const low = new Uint8Array(buffer, dataOffset, count);
    const high = new Uint8Array(buffer, dataOffset + count, count);
    const steps = new Uint16Array(count);
    const values = new Float32Array(count);
    for (let i = 0; i < count; i++) {
        steps[i] = predict(steps, i, width) + fromZigzag(low[i]! | (high[i]! << 8));
        values[i] = minElevation + steps[i]! * heightStep;
    }
    return { header, values };
}

/** Value at `i` if the terrain continued as a plane from the neighbours already known; 0 for the first one. */
function predict(steps: Uint16Array, i: number, width: number): number {
    const hasWest = i % width > 0;
    if (i < width) return hasWest ? steps[i - 1]! : 0;
    const north = steps[i - width]!;
    return hasWest ? steps[i - 1]! + north - steps[i - width - 1]! : north;
}

/**
 * Small differences of either sign as small numbers: 0, −1, 1, −2 … → 0, 1, 2, 3 … Taken modulo 2¹⁶, which loses
 * nothing, as the sums are, too.
 */
function toZigzag(difference: number): number {
    const signed = (difference << 16) >> 16;
    return ((signed << 1) ^ (signed >> 15)) & 0xffff;
}

const fromZigzag = (n: number): number => (n >>> 1) ^ -(n & 1);
