export interface AttributedSource {
    readonly attribution: string;
}

/** Collects the attributions of all configured data sources (FR-ATTR-001). */
export class GetAttributionsUseCase {
    constructor(private readonly sources: readonly AttributedSource[]) {}

    execute(): string[] {
        return [...new Set(this.sources.map((s) => s.attribution))];
    }
}
