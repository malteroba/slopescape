import { deflateRawSync } from 'node:zlib';

/** A ZIP archive of deflated files. */
export function zip(files: Record<string, string>): Uint8Array<ArrayBuffer> {
    const local: Buffer[] = [];
    const directory: Buffer[] = [];
    let offset = 0;
    for (const [name, text] of Object.entries(files)) {
        const content = deflateRawSync(text);
        const header = Buffer.alloc(30);
        header.writeUInt32LE(0x04034b50, 0);
        header.writeUInt16LE(name.length, 26);
        const entry = Buffer.alloc(46);
        entry.writeUInt32LE(0x02014b50, 0);
        entry.writeUInt16LE(8, 10);
        entry.writeUInt32LE(content.length, 20);
        entry.writeUInt16LE(name.length, 28);
        entry.writeUInt32LE(offset, 42);
        local.push(header, Buffer.from(name), content);
        directory.push(entry, Buffer.from(name));
        offset += header.length + name.length + content.length;
    }
    const end = Buffer.alloc(22);
    end.writeUInt32LE(0x06054b50, 0);
    end.writeUInt16LE(Object.keys(files).length, 10);
    end.writeUInt32LE(offset, 16);
    return new Uint8Array(Buffer.concat([...local, ...directory, end]));
}
