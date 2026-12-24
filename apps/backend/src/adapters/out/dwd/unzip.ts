import { promisify } from 'node:util';
import { inflateRaw } from 'node:zlib';

const END_OF_DIRECTORY = 0x06054b50;
const END_OF_DIRECTORY_SIZE = 22;
const DIRECTORY_ENTRY_SIZE = 46;
const LOCAL_HEADER_SIZE = 30;
const DEFLATED = 8;

/** The content of the first file in a small ZIP archive whose name matches, `undefined` if there is none. */
export async function unzipFile(archive: Buffer, name: RegExp): Promise<Buffer | undefined> {
    let end = archive.length - END_OF_DIRECTORY_SIZE;
    while (end >= 0 && archive.readUInt32LE(end) !== END_OF_DIRECTORY) end--;
    if (end < 0) throw new Error('Not a ZIP archive');
    let entry = archive.readUInt32LE(end + 16);
    for (let count = archive.readUInt16LE(end + 10); count > 0; count--) {
        const nameLength = archive.readUInt16LE(entry + 28);
        const fileName = archive.toString('latin1', entry + DIRECTORY_ENTRY_SIZE, entry + DIRECTORY_ENTRY_SIZE + nameLength);
        if (name.test(fileName)) {
            const local = archive.readUInt32LE(entry + 42);
            const start = local + LOCAL_HEADER_SIZE + archive.readUInt16LE(local + 26) + archive.readUInt16LE(local + 28);
            const content = archive.subarray(start, start + archive.readUInt32LE(entry + 20));
            return archive.readUInt16LE(entry + 10) === DEFLATED ? promisify(inflateRaw)(content) : content;
        }
        entry += DIRECTORY_ENTRY_SIZE + nameLength + archive.readUInt16LE(entry + 30) + archive.readUInt16LE(entry + 32);
    }
    return undefined;
}
