// @ts-check
import js from '@eslint/js';
import eslintConfigPrettier from 'eslint-config-prettier';
import boundaries from 'eslint-plugin-boundaries';
import { defineConfig, globalIgnores } from 'eslint/config';
import globals from 'globals';
import tseslint from 'typescript-eslint';

const SAME_APP = { app: '{{ from.element.captured.app }}' };

/**
 * Hexagonal architecture (see specs/02-architecture.md):
 *   domain      -> domain
 *   application -> application, domain
 *   adapters    -> adapters, application, domain, contracts
 *   main        -> everything of its own app (composition root)
 *   config      -> nothing local
 * Cross-app imports are forbidden; shared code lives in packages/contracts.
 */
const architecture = {
    files: ['apps/*/src/**/*.ts', 'apps/*/test/**/*.ts', 'packages/contracts/src/**/*.ts'],
    plugins: { boundaries },
    settings: {
        'import/resolver': {
            typescript: {
                noWarnOnMultipleProjects: true,
                project: ['apps/backend/tsconfig.json', 'apps/frontend/tsconfig.app.json', 'packages/contracts/tsconfig.json'],
            },
        },
        'boundaries/elements': [
            { type: 'contracts', pattern: 'packages/contracts/src', partialMatch: false },
            { type: 'domain', pattern: 'apps/*/src/domain', capture: ['app'], partialMatch: false },
            { type: 'application', pattern: 'apps/*/src/application', capture: ['app'], partialMatch: false },
            { type: 'adapters', pattern: 'apps/*/src/adapters', capture: ['app'], partialMatch: false },
            { type: 'config', pattern: 'apps/*/src/config', capture: ['app'], partialMatch: false },
            // Files directly in src/ (main.ts = composition root). Must stay after the layer descriptors (first match wins).
            { type: 'main', pattern: 'apps/*/src', capture: ['app'], partialMatch: false },
            { type: 'test-support', pattern: 'apps/*/test', capture: ['app'], partialMatch: false },
        ],
        'boundaries/files': [{ pattern: '**/*.test.ts', category: 'test' }],
    },
    rules: {
        'boundaries/dependencies': [
            'error',
            {
                default: 'disallow',
                policies: [
                    { from: { element: { type: 'contracts' } }, allow: { to: { element: { type: 'contracts' } } } },
                    {
                        from: { element: { type: 'domain' } },
                        allow: { to: { element: { type: 'domain', captured: SAME_APP } } },
                    },
                    {
                        from: { element: { type: 'application' } },
                        allow: { to: { element: { types: ['application', 'domain'], captured: SAME_APP } } },
                    },
                    {
                        from: { element: { type: 'adapters' } },
                        allow: [
                            { to: { element: { types: ['adapters', 'application', 'domain'], captured: SAME_APP } } },
                            { to: { element: { type: 'contracts' } } },
                        ],
                    },
                    {
                        from: { element: { type: 'main' } },
                        allow: [
                            {
                                to: {
                                    element: {
                                        types: ['adapters', 'application', 'domain', 'config'],
                                        captured: SAME_APP,
                                    },
                                },
                            },
                            { to: { element: { type: 'contracts' } } },
                        ],
                    },
                    // Tests and fakes may reach into any layer of their own app.
                    {
                        from: { file: { categories: 'test' } },
                        allow: [
                            {
                                to: {
                                    element: { types: ['adapters', 'application', 'domain', 'config', 'test-support'], captured: SAME_APP },
                                },
                            },
                            { to: { element: { type: 'contracts' } } },
                        ],
                    },
                    {
                        from: { element: { type: 'test-support' } },
                        allow: [
                            { to: { element: { types: ['application', 'domain', 'test-support'], captured: SAME_APP } } },
                            { to: { element: { type: 'contracts' } } },
                        ],
                    },
                ],
            },
        ],
    },
};

/** Frameworks and I/O libraries stay out of the inner hexagon. */
const restrictedInCore = {
    files: ['apps/*/src/domain/**/*.ts', 'apps/*/src/application/**/*.ts'],
    ignores: ['**/*.test.ts'],
    rules: {
        'no-restricted-imports': [
            'error',
            {
                patterns: [
                    {
                        regex: '^(three|three/.*|fastify|@fastify/.*|geotiff|zod|leaflet|maplibre-gl|node:.*)$',
                        message: 'Domain and application must not depend on frameworks or I/O libraries. Use a port.',
                    },
                    {
                        regex: '^@slopescape/contracts$',
                        message: 'Contracts (DTOs) are only allowed in adapters. Map them to domain types there.',
                    },
                ],
            },
        ],
    },
};

/** three.js is confined to its renderer adapter. */
const threeOnlyInRenderer = {
    files: ['apps/frontend/src/**/*.ts'],
    // domain/application are already covered (stricter) by restrictedInCore
    ignores: ['apps/frontend/src/adapters/out/three/**', 'apps/frontend/src/domain/**', 'apps/frontend/src/application/**'],
    rules: {
        'no-restricted-imports': [
            'error',
            {
                patterns: [
                    {
                        regex: '^three(/.*)?$',
                        message: 'three.js may only be used in apps/frontend/src/adapters/out/three.',
                    },
                ],
            },
        ],
    },
};

/**
 * Rules that need type information, e.g. for promises nobody waits for.
 * TypeScript only: the plain JavaScript files belong to no tsconfig.
 */
const typeChecked = {
    files: ['**/*.ts'],
    extends: [tseslint.configs.recommendedTypeCheckedOnly],
    languageOptions: { parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname } },
    rules: {
        // implementations of asynchronous ports and Fastify handlers are `async` without having to wait for anything
        '@typescript-eslint/require-await': 'off',
    },
};

/** Vitest matchers (`expect.any`), parsed JSON responses and mocked methods are untyped or unbound by design. */
const typeCheckedTests = {
    files: ['**/test/**/*.ts'],
    rules: {
        '@typescript-eslint/no-unsafe-argument': 'off',
        '@typescript-eslint/no-unsafe-assignment': 'off',
        '@typescript-eslint/no-unsafe-member-access': 'off',
        '@typescript-eslint/no-unsafe-return': 'off',
        '@typescript-eslint/unbound-method': 'off',
    },
};

export default defineConfig(
    globalIgnores(['**/dist/**', '**/coverage/**', '**/node_modules/**', 'temp/**', '.cache/**', '.claude/**']),
    js.configs.recommended,
    tseslint.configs.recommended,
    typeChecked,
    typeCheckedTests,
    eslintConfigPrettier,
    {
        rules: {
            '@typescript-eslint/unified-signatures': 'off',
            // allow to always explicitly define a type
            '@typescript-eslint/no-inferrable-types': 'off',
            // allow unused vars during development, but show a warning
            '@typescript-eslint/no-unused-vars': ['warn', { argsIgnorePattern: '^_' }],
            '@typescript-eslint/no-empty-function': 'warn',
            '@typescript-eslint/consistent-type-imports': 'error',
            '@typescript-eslint/explicit-function-return-type': ['error', { allowExpressions: true }],
        },
    },
    {
        files: ['apps/backend/**/*.ts', 'packages/**/*.ts', '*.{ts,mjs}', 'test/**/*.ts', '**/*.config.ts'],
        languageOptions: { globals: globals.node },
    },
    {
        files: ['apps/frontend/src/**/*.ts', 'apps/frontend/test/**/*.ts'],
        languageOptions: { globals: globals.browser },
    },
    architecture,
    restrictedInCore,
    threeOnlyInRenderer
);
