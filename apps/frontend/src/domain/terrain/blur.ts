/** Two box blurs in each direction (close to a Gaussian), in a time that does not depend on the radius. */
export function blur(values: Float32Array, width: number, height: number, radiusCols: number, radiusRows: number): Float32Array {
    // each of the two passes takes half of the variance, so together they reach about the radius
    const cols = Math.max(1, Math.round(radiusCols / Math.SQRT2));
    const rows = Math.max(1, Math.round(radiusRows / Math.SQRT2));
    const from = Float32Array.from(values);
    const to = new Float32Array(values.length);
    for (let pass = 0; pass < 2; pass++) {
        boxRows(from, to, width, height, cols);
        boxColumns(to, from, width, height, rows);
    }
    return from;
}

/**
 * Means over up to `2 radius + 1` samples along each row. Near the edges the window gets smaller on both sides, so an
 * even slope stays the same there instead of looking like a hollow or a ridge.
 */
function boxRows(from: Float32Array, to: Float32Array, width: number, height: number, radius: number): void {
    for (let row = 0; row < height; row++) {
        const start = row * width;
        let sum = 0;
        let first = 0;
        let end = 0;
        for (let col = 0; col < width; col++) {
            const reach = Math.min(radius, col, width - 1 - col);
            while (end <= col + reach) sum += from[start + end++]!;
            while (first < col - reach) sum -= from[start + first++]!;
            to[start + col] = sum / (end - first);
        }
    }
}

/** Like `boxRows` along the columns, still walking the memory row by row. */
function boxColumns(from: Float32Array, to: Float32Array, width: number, height: number, radius: number): void {
    const sums = new Float64Array(width);
    let first = 0;
    let end = 0;
    const add = (row: number, sign: 1 | -1): void => {
        for (let col = 0; col < width; col++) sums[col]! += sign * from[row * width + col]!;
    };
    for (let row = 0; row < height; row++) {
        const reach = Math.min(radius, row, height - 1 - row);
        while (end <= row + reach) add(end++, 1);
        while (first < row - reach) add(first++, -1);
        for (let col = 0; col < width; col++) to[row * width + col] = sums[col]! / (end - first);
    }
}
