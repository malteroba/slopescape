import { beforeAll, describe, expect, it } from 'vitest';
import { ESLint } from 'eslint';
import { fileURLToPath } from 'node:url';

/**
 * Guards the hexagonal architecture rules in eslint.config.mjs against regressions:
 * each case lints a virtual file and asserts whether an architecture rule fires.
 */
const eslint = new ESLint({ cwd: fileURLToPath(new URL('../..', import.meta.url)) });

const ARCHITECTURE_RULES = new Set(['boundaries/dependencies', 'no-restricted-imports']);

async function architectureViolations(filePath: string, importLine: string): Promise<string[]> {
    const [result] = await eslint.lintText(`${importLine}\nexport const used = x;\n`, { filePath });
    return (result?.messages ?? [])
        .filter((message) => message.ruleId !== null && ARCHITECTURE_RULES.has(message.ruleId))
        .map((message) => `${message.ruleId}: ${message.message}`);
}

interface Case {
    name: string;
    file: string;
    importLine: string;
}

const forbidden: Case[] = [
    {
        name: 'domain -> adapters',
        file: 'apps/backend/src/domain/probe.ts',
        importLine: "import { buildServer as x } from '@/adapters/in/http/server';",
    },
    {
        name: 'domain -> application',
        file: 'apps/frontend/src/domain/probe.ts',
        importLine: "import { SelectRegionUseCase as x } from '@/application/usecases/select-region-use-case';",
    },
    {
        name: 'application -> adapters',
        file: 'apps/backend/src/application/probe.ts',
        importLine: "import { toProblem as x } from '@/adapters/in/http/problem-mapper';",
    },
    {
        name: 'domain -> other app',
        file: 'apps/frontend/src/domain/probe.ts',
        importLine: "import { BoundingBox as x } from '../../../backend/src/domain/bounding-box';",
    },
    {
        name: 'config -> domain',
        file: 'apps/backend/src/config/probe.ts',
        importLine: "import { BoundingBox as x } from '@/domain/bounding-box';",
    },
    {
        name: 'contracts in domain',
        file: 'apps/frontend/src/domain/probe.ts',
        importLine: "import { decodeTerrain as x } from '@slopescape/contracts';",
    },
    {
        name: 'framework in application',
        file: 'apps/backend/src/application/probe.ts',
        importLine: "import { z as x } from 'zod';",
    },
    {
        name: 'node built-in in domain',
        file: 'apps/backend/src/domain/probe.ts',
        importLine: "import { readFile as x } from 'node:fs/promises';",
    },
    {
        name: 'three.js in domain',
        file: 'apps/frontend/src/domain/probe.ts',
        importLine: "import * as x from 'three';",
    },
    {
        name: 'three.js outside the three adapter',
        file: 'apps/frontend/src/adapters/out/http/probe.ts',
        importLine: "import * as x from 'three';",
    },
];

const allowed: Case[] = [
    {
        name: 'domain -> domain',
        file: 'apps/backend/src/domain/probe.ts',
        importLine: "import { BoundingBox as x } from './bounding-box';",
    },
    {
        name: 'application -> domain',
        file: 'apps/backend/src/application/probe.ts',
        importLine: "import { BoundingBox as x } from '@/domain/bounding-box';",
    },
    {
        name: 'adapters -> application + contracts',
        file: 'apps/frontend/src/adapters/out/http/probe.ts',
        importLine: "import { decodeTerrain as x } from '@slopescape/contracts';",
    },
    {
        name: 'three.js inside the three adapter',
        file: 'apps/frontend/src/adapters/out/three/probe.ts',
        importLine: "import * as x from 'three';",
    },
    {
        name: 'main -> adapters',
        file: 'apps/backend/src/main.ts',
        importLine: "import { buildServer as x } from '@/adapters/in/http/server';",
    },
    {
        name: 'test -> fakes',
        file: 'apps/backend/src/application/usecases/probe.test.ts',
        importLine: "import { FakeElevationTileSource as x } from '~/fakes/fake-elevation-tile-source';",
    },
];

describe('hexagonal architecture rules', () => {
    // ESLint loads its config and plugins on the first run, which can exceed the test timeout on a busy machine.
    beforeAll(async () => {
        await architectureViolations('apps/backend/src/domain/probe.ts', "import { BoundingBox as x } from './bounding-box';");
    }, 60_000);

    it.each(forbidden)('rejects $name', async ({ file, importLine }) => {
        expect(await architectureViolations(file, importLine)).not.toHaveLength(0);
    });

    it.each(allowed)('allows $name', async ({ file, importLine }) => {
        expect(await architectureViolations(file, importLine)).toEqual([]);
    });
});
