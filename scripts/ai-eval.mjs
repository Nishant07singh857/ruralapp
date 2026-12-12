#!/usr/bin/env node
// AI eval runner (10/10 GAPS): runs the fixture quality gate
// (tests/unit/ai-eval-offline-perf.test.ts -> src/lib/ai-eval.ts) and
// exits non-zero when pass/safety thresholds are missed. CI job: ai-eval
// in docs/CI_WORKFLOW.yml. Mock provider = recorded outputs in
// tests/fixtures/ai-eval.json; add staging-recorded outputs there.
import { spawnSync } from 'node:child_process'

const result = spawnSync(
  'npx',
  ['vitest', 'run', 'tests/unit/ai-eval-offline-perf.test.ts', '-t', 'AI eval'],
  { stdio: 'inherit' },
)
if (result.status !== 0) {
  console.error('[ai-eval] QUALITY GATE FAILED — see failures above. Do not lower thresholds; fix the parser/prompt or the fixture with justification.')
  process.exit(result.status ?? 1)
}
console.log('[ai-eval] quality gate passed (passRate + safetyPassRate at threshold)')
