#!/usr/bin/env node
// Compares a Playwright JSON report with e2e/known-failures.txt.
//   npx playwright test --reporter=json > report.json; node scripts/e2e-diff.mjs report.json
// Prints failures that are not known (new regressions) and known entries that ran and passed (un-quarantine them).
// Exits 1 when there is a new failure.
import fs from 'node:fs';

const [reportPath = 'e2e-report.json'] = process.argv.slice(2);
const report = JSON.parse(fs.readFileSync(reportPath, 'utf8'));
const known = new Map(fs.readFileSync(new URL('../e2e/known-failures.txt', import.meta.url), 'utf8').split('\n')
  .map((line) => line.trim()).filter((line) => line && !line.startsWith('#'))
  .map((line) => { const [id, owner = ''] = line.split(' | '); return [id.trim(), owner.trim()]; }));

const results = [];
const walk = (suite, file) => {
  for (const spec of suite.specs ?? []) {
    for (const test of spec.tests ?? []) {
      const outcome = test.results.at(-1)?.status ?? 'skipped';
      results.push({ id: `${(spec.file ?? file).replace(/^e2e\//, '')} › ${spec.title}`, outcome, annotations: test.annotations ?? [] });
    }
  }
  for (const child of suite.suites ?? []) walk(child, suite.file ?? file);
};
for (const suite of report.suites ?? []) walk(suite, suite.file);

const failed = results.filter((result) => ['failed', 'timedOut', 'interrupted'].includes(result.outcome));
const fresh = failed.filter((result) => !known.has(result.id));
const healed = results.filter((result) => known.has(result.id) && result.outcome === 'passed');
const counts = results.reduce((all, result) => ({ ...all, [result.outcome]: (all[result.outcome] ?? 0) + 1 }), {});
console.log(`e2e: ${Object.entries(counts).map(([k, v]) => `${v} ${k}`).join(', ')}; ${known.size} known failures quarantined`);
for (const result of fresh) console.log(`NEW FAILURE  ${result.id}`);
for (const result of failed.filter((entry) => known.has(entry.id))) console.log(`known        ${result.id}  (${known.get(result.id)})`);
for (const result of healed) console.log(`NOW PASSES   ${result.id}  (remove test.fixme and its line in e2e/known-failures.txt)`);
process.exit(fresh.length ? 1 : 0);
