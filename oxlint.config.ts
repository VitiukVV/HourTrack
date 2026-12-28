import { defineConfig, type OxlintOverride } from 'oxlint';

const SRC = 'src';
const TESTS = ['**/*.test.*'];

/** The app shell: the `app/` dir plus the composition-root files at the src root. */
const SHELL = ['app', 'App', 'main'];

/**
 * One forbidden layer edge: `files` (tests exempt) must not import any of
 * `targets` (src-relative paths such as `features` or `lib/db/schema`), by
 * alias or by a relative path climbing into them, statically or via `import()`.
 * An override replaces a rule's options, so a directory that has several
 * forbidden targets needs them all in ONE block.
 */
function layerBoundary(
  layer: string,
  targets: string[],
  message: string,
  paths: { name: string; importNames: string[]; message: string }[] = [],
): OxlintOverride {
  const group = targets.flatMap((t) => [`@/${t}`, `@/${t}/**`, `**/../${t}`, `**/../${t}/**`]);
  return {
    files: [`${SRC}/${layer}/**/*.{ts,tsx}`],
    excludeFiles: TESTS,
    rules: {
      'no-restricted-imports': ['error', { paths, patterns: [{ group, message }] }],
    },
  };
}

export default defineConfig({
  plugins: ['typescript', 'react', 'oxc'],
  jsPlugins: ['./scripts/oxlint-plugin.mjs'],
  options: { typeAware: true, reportUnusedDisableDirectives: 'error' },
  categories: { correctness: 'error' },
  ignorePatterns: [
    '**/dist/**',
    '**/build/**',
    '**/coverage/**',
    '**/dev-dist/**',
    // Playwright artifacts a local e2e run leaves on disk.
    '**/playwright-report/**',
    '**/test-results/**',
    // shadcn primitives are vendor code. Only these files: our own components
    // in the same folder (pickers, TimeInput) are linted.
    ...['button', 'dialog', 'dropdown-menu', 'input', 'popover', 'select', 'switch'].map(
      (name) => `${SRC}/components/ui/${name}.tsx`,
    ),
  ],
  // On top of the `correctness` set.
  rules: {
    'no-array-constructor': 'error',
    'no-case-declarations': 'error',
    'no-empty': 'error',
    'no-fallthrough': 'error',
    'no-prototype-builtins': 'error',
    'no-redeclare': 'error',
    'no-regex-spaces': 'error',
    'no-unexpected-multiline': 'error',
    'no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_' }],
    'no-var': 'error',
    'prefer-const': 'error',
    'prefer-rest-params': 'error',
    'prefer-spread': 'error',
    'react/display-name': 'error',
    'react/jsx-no-comment-textnodes': 'error',
    'react/jsx-no-target-blank': 'error',
    'react/no-unescaped-entities': 'error',
    'react/no-unknown-property': 'error',
    'react/only-export-components': ['error', { allowConstantExport: true }],
    'react/rules-of-hooks': 'error',
    'typescript/ban-ts-comment': 'error',
    'typescript/consistent-type-imports': [
      'error',
      { prefer: 'type-imports', fixStyle: 'inline-type-imports' },
    ],
    'typescript/no-empty-object-type': 'error',
    'typescript/no-explicit-any': 'error',
    'typescript/no-namespace': 'error',
    'typescript/no-require-imports': 'error',
    'typescript/no-unnecessary-type-constraint': 'error',
    'typescript/no-unsafe-function-type': 'error',

    // Part of `correctness`, not used here: rules for the React Compiler…
    'react/globals': 'off',
    'react/incompatible-library': 'off',
    'react/preserve-manual-memoization': 'off',
    'react/purity': 'off',
    'react/refs': 'off',
    'react/set-state-in-effect': 'off',
    // …and type-aware ones that only fire on test doubles and intended code.
    'typescript/no-base-to-string': 'off',
    'typescript/no-implied-eval': 'off',
    'typescript/no-misused-spread': 'off',
    'typescript/no-redundant-type-constituents': 'off',
    'typescript/require-array-sort-compare': 'off',
    'typescript/unbound-method': 'off',
  },
  overrides: [
    { files: TESTS, rules: { 'typescript/no-floating-promises': 'off' } },
    {
      files: [`${SRC}/**/*.{ts,tsx}`],
      excludeFiles: TESTS,
      rules: { 'hourtrack/no-voided-mutate-async': 'error' },
    },
    // Layer edges (spec 002). shared (domain types + pure utils) sits at the
    // bottom, lib above it, components and features above that, pages and the
    // app shell on top. Features may import each other.
    layerBoundary(
      'shared',
      ['lib', 'features', 'pages', ...SHELL, 'components'],
      'src/shared is the bottom layer: it must not import lib, features, pages, app or components.',
    ),
    layerBoundary(
      'lib',
      ['features', 'pages', ...SHELL, 'components'],
      'src/lib is the bottom layer: it must not import features, pages, app or components.',
    ),
    layerBoundary(
      'features',
      ['pages', ...SHELL],
      'Features must not import pages or the app shell.',
    ),
    layerBoundary(
      'components',
      ['features', 'pages', ...SHELL],
      'Shared components must not import features, pages or the app shell.',
    ),
    layerBoundary(
      'pages',
      ['lib/db/schema'],
      'Pages must not import the raw schema module (lib/db/schema); use @/lib/db helpers or feature hooks.',
      // Spec 006: pages read through feature hooks (live reads), never the singleton.
      [
        {
          name: '@/lib/db',
          importNames: ['db'],
          message: 'Pages must not use the db singleton; read through a feature hook.',
        },
      ],
    ),
  ],
});
