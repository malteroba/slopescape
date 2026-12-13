/** Same shape as the adapters' `FetchFn` (fakes must not import adapters). */
type FetchFn = (input: string, init?: RequestInit) => Promise<Response>;

/** Serves files by URL with HTTP range requests (206), 404 for unknown URLs; records every request. */
export class FakeRangeServer {
    readonly requests: { url: string; range: string | null; userAgent: string | null }[] = [];
    readonly files = new Map<string, Uint8Array>();
    /** Answer with this status instead (e.g. 200 for a server ignoring ranges, 503). */
    status: number | undefined;

    readonly fn: FetchFn = async (url, init) => {
        const headers = new Headers(init?.headers);
        this.requests.push({ url, range: headers.get('Range'), userAgent: headers.get('User-Agent') });
        if (this.status !== undefined) return new Response(new Uint8Array(8), { status: this.status });
        const file = this.files.get(url);
        if (!file) return new Response(null, { status: 404 });
        const [, from, to] = /^bytes=(\d+)-(\d+)$/.exec(headers.get('Range') ?? '') ?? [];
        const start = Number(from);
        if (start >= file.length) return new Response(null, { status: 416 });
        return new Response(file.slice(start, Math.min(Number(to) + 1, file.length)), { status: 206 });
    };
}
