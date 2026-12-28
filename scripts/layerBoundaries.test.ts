import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { execPath } from 'node:process';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import config from '../oxlint.config';

/**
 * Spec 002 — regression test for the layer edges in the root `oxlint.config.ts`.
 * `pnpm lint` only proves today's code is clean; this proves the rules still
 * fire (a later override for the same rule silently replaces its options, a
 * widened ignore or a glob typo turns them off).
 *
 * oxlint has no in-process API, so every case becomes a file in a temporary
 * tree with the same layout, and one run lints them all.
 */
const RULES = /no-restricted-imports|no-voided-mutate-async/;

const staticImport = (spec: string) => `import x from '${spec}';\nexport default x;\n`;
const namedImport = (name: string, spec: string) =>
  `import { ${name} } from '${spec}';\nexport default ${name};\n`;
const voidedMutate =
  'declare const m: { mutateAsync(v: number): Promise<void> };\nvoid m.mutateAsync(1);\n';
const dynamicImport = (spec: string) => `export const load = () => import('${spec}');\n`;

const CASES: [file: string, code: string, blocked: boolean][] = [
  // shared (domain types + pure utils) sits below everything, lib included
  ['src/shared/utils/a.ts', staticImport('@/lib/date'), true],
  ['src/shared/utils/a.ts', staticImport('../../features/x/a'), true],
  ['src/shared/types/a.ts', dynamicImport('@/components/ui/TimeInput'), true],
  ['src/shared/utils/a.ts', staticImport('@/shared/types'), false],
  ['src/lib/a.ts', staticImport('@/shared/utils'), false],
  // lib is the bottom app layer
  ['src/lib/a.ts', staticImport('@/features/calendar/MonthView'), true],
  ['src/lib/sub/a.ts', staticImport('../../components/ui/TimeInput'), true],
  ['src/lib/a.ts', staticImport('@/app'), true],
  ['src/lib/a.ts', staticImport('@/App'), true],
  ['src/lib/a.ts', staticImport('../main'), true],
  ['src/lib/a.ts', dynamicImport('@/features/x/a'), true],
  ['src/lib/a.ts', staticImport('@/lib/date'), false],
  // features: not pages / app
  ['src/features/x/a.ts', staticImport('../../app/AppLayout'), true],
  ['src/features/x/a.ts', staticImport('@/pages/DayPage'), true],
  ['src/features/x/a.ts', dynamicImport('@/pages/DayPage'), true],
  ['src/features/x/a.ts', staticImport('@/features/y/b'), false],
  ['src/features/x/a.ts', staticImport('../y/b'), false],
  // components: not features / pages / app (own files in components/ui included)
  ['src/components/ui/TimeInput.tsx', staticImport('@/features/x/a'), true],
  ['src/components/a.tsx', staticImport('@/features'), true],
  ['src/components/a.tsx', staticImport('@/lib/utils/utils'), false],
  // pages: not the raw schema, not the db singleton (spec 006 — read through hooks)
  ['src/pages/P.tsx', staticImport('@/lib/db/schema'), true],
  ['src/pages/P.tsx', namedImport('db', '@/lib/db'), true],
  ['src/pages/P.tsx', namedImport('getSettings', '@/lib/db'), false],
  ['src/pages/P.tsx', staticImport('@/features/x/a'), false],
  // spec 007: no voided mutateAsync — in every layer, the shell included
  ['src/features/x/a.tsx', voidedMutate, true],
  ['src/pages/P.tsx', voidedMutate, true],
  ['src/app/shell/S.tsx', voidedMutate, true],
  ['src/features/x/a.tsx', 'declare const m: { mutate(v: number): void };\nm.mutate(1);\n', false],
  ['src/features/x/a.test.tsx', voidedMutate, false],
  // tests are exempt
  ['src/lib/a.test.ts', staticImport('@/features/x/a'), false],
];

/** Each case in a file of its own, next to the path it stands for. */
const caseFile = (file: string, index: number) => file.replace(/([^/]+)$/, `case${index}-$1`);

let root: string;
const flagged = new Set<string>();

beforeAll(() => {
  root = mkdtempSync(join(tmpdir(), 'hourtrack-lint-'));
  // Config globs are relative to the config file, so it goes to the tree's root.
  const plugin = resolve('scripts/oxlint-plugin.mjs');
  const options = { ...config.options, typeAware: false };
  writeFileSync(
    join(root, '.oxlintrc.json'),
    JSON.stringify({ ...config, options, jsPlugins: [plugin] }),
  );
  CASES.forEach(([file, code], index) => {
    const path = join(root, caseFile(file, index));
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, code);
  });

  let output: string;
  try {
    output = execFileSync(
      execPath,
      [resolve('node_modules/oxlint/bin/oxlint'), '--format', 'json'],
      { cwd: root, encoding: 'utf8' },
    );
  } catch (err) {
    // Exit code 1 = problems found, which is what most cases are for.
    output = (err as { stdout: string }).stdout;
  }
  const report = JSON.parse(output) as {
    number_of_files: number;
    diagnostics: { code: string; filename: string }[];
  };
  expect(report.number_of_files).toBe(CASES.length);
  for (const { code, filename } of report.diagnostics) {
    if (RULES.test(code)) flagged.add(filename.replaceAll('\\', '/'));
  }
}, 30_000);

afterAll(() => rmSync(root, { recursive: true, force: true }));

describe('layer boundaries', () => {
  it.each(CASES.map((c, index) => [...c, index] as const))(
    '%s: %s → blocked: %s',
    (file, _code, blocked, index) => {
      expect(flagged.has(caseFile(file, index))).toBe(blocked);
    },
  );
});
