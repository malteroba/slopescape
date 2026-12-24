export const TERRAIN_CONTENT_TYPE = 'application/vnd.slopescape.terrain';
export const TERRAIN_FORMAT_VERSION = 1;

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
    minElevation: number;
    maxElevation: number;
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

const alignTo4 = (n: number): number => (n + 3) & ~3;

export function encodeTerrain(header: TerrainHeaderDto, values: Float32Array): ArrayBuffer {
    if (values.length !== header.width * header.height) {
        throw new TerrainFormatError(`Expected ${header.width * header.height} values, got ${values.length}`);
    }
    const json = new TextEncoder().encode(JSON.stringify(header));
    const dataOffset = alignTo4(PREAMBLE_BYTES + json.byteLength);
    const buffer = new ArrayBuffer(dataOffset + values.length * 4);
    const view = new DataView(buffer);

    for (let i = 0; i < MAGIC.length; i++) {
        view.setUint8(i, MAGIC.charCodeAt(i));
    }
    view.setUint16(4, TERRAIN_FORMAT_VERSION, true);
    view.setUint16(6, 0, true);
    view.setUint32(8, json.byteLength, true);
    new Uint8Array(buffer, PREAMBLE_BYTES, json.byteLength).set(json);
    for (let i = 0; i < values.length; i++) {
        view.setFloat32(dataOffset + i * 4, values[i]!, true);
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
    const dataOffset = alignTo4(PREAMBLE_BYTES + jsonLength);
    const count = header.width * header.height;
    if (buffer.byteLength < dataOffset + count * 4) {
        throw new TerrainFormatError('Buffer truncated');
    }
    const values = new Float32Array(count);
    for (let i = 0; i < count; i++) {
        values[i] = view.getFloat32(dataOffset + i * 4, true);
    }
    return { header, values };
}
