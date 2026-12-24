/** Hash of a lattice point in [0, 1), the same for the same point. */
function lattice(x: number, z: number): number {
    let h = Math.imul(x, 0x27d4eb2d) ^ Math.imul(z, 0x165667b1);
    h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
    h ^= h >>> 13;
    return (h >>> 0) / 4294967296;
}

/** Smooth, deterministic noise in [-1, 1] with features of about 1 unit (value noise). */
export function valueNoise(x: number, z: number): number {
    const x0 = Math.floor(x);
    const z0 = Math.floor(z);
    const tx = x - x0;
    const tz = z - z0;
    const u = tx * tx * (3 - 2 * tx);
    const v = tz * tz * (3 - 2 * tz);
    const north = lattice(x0, z0) + (lattice(x0 + 1, z0) - lattice(x0, z0)) * u;
    const south = lattice(x0, z0 + 1) + (lattice(x0 + 1, z0 + 1) - lattice(x0, z0 + 1)) * u;
    return 2 * (north + (south - north) * v) - 1;
}
