import { FakeLogger } from './fake-logger';

type Answer = unknown;

/** A `fetch` answering by the start of the URL; anything else is a 404. A `Response` is returned as it is (once), other values as JSON. */
export function fakeJsonApi(answers: Readonly<Record<string, Answer>>): {
    urls: string[];
    options: { userAgent: string; log: FakeLogger; fetchFn: (url: string) => Promise<Response>; retry: { attempts: number } };
} {
    const urls: string[] = [];
    const fetchFn = async (url: string): Promise<Response> => {
        urls.push(url);
        // the longest match, so a more specific URL wins
        const start = Object.keys(answers)
            .filter((candidate) => url.startsWith(candidate))
            .sort((a, b) => b.length - a.length)[0];
        if (start === undefined) return new Response('', { status: 404 });
        const answer = answers[start];
        return answer instanceof Response ? answer : Response.json(answer);
    };
    return { urls, options: { userAgent: 'test', log: new FakeLogger(), fetchFn, retry: { attempts: 1 } } };
}
