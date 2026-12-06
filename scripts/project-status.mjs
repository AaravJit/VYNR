#!/usr/bin/env node
/**
 * Refreshes the measured fields of PROJECT_STATUS.json from real runs:
 * app test counts (Jest JSON), server test counts (node:test TAP), and the
 * git revision and branch they ran against. Everything else in the file is
 * maintained by hand and reviewed with the code.
 *
 *   node scripts/project-status.mjs            # run both suites, then update
 *   node scripts/project-status.mjs --check    # fail if the file is not valid against its documented shape
 *
 * It never invents numbers: if a suite fails to run, its counts are left
 * unchanged and the script exits non-zero.
 */
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const root = new URL('..', import.meta.url).pathname;
const file = join(root, 'PROJECT_STATUS.json');
const status = JSON.parse(readFileSync(file, 'utf8'));

if (process.argv.includes('--check')) {
  const missing = ['project', 'schemaVersion', 'lastVerified', 'phase', 'activeBranch', 'sourceRevision', 'pullRequests', 'verification', 'features', 'deployment', 'launchBlockers', 'nextActions', 'ownerDecisions'].filter((k) => !(k in status));
  if (missing.length) {
    console.error(`PROJECT_STATUS.json is missing: ${missing.join(', ')}`);
    process.exit(1);
  }
  console.log('PROJECT_STATUS.json has every required section.');
  process.exit(0);
}

const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trim();
let failed = false;

// App tests: Jest's JSON report.
const tmp = mkdtempSync(join(tmpdir(), 'vynr-status-'));
const jestOut = join(tmp, 'jest.json');
const jest = spawnSync('npx', ['jest', '--ci', '--json', `--outputFile=${jestOut}`], { cwd: root, encoding: 'utf8', stdio: ['ignore', 'ignore', 'pipe'] });
try {
  const r = JSON.parse(readFileSync(jestOut, 'utf8'));
  status.verification.appTests = { passed: r.numPassedTests, failed: r.numFailedTests, total: r.numTotalTests, suites: r.numTotalTestSuites, command: 'npm test -- --ci' };
  if (r.numFailedTests > 0 || jest.status !== 0) failed = true;
} catch {
  console.error('Could not read the Jest report; app counts left unchanged.');
  failed = true;
}
rmSync(tmp, { recursive: true, force: true });

// Server tests: node:test TAP summary lines (# tests N, # pass N, # fail N).
const server = spawnSync('node', ['--test', '--test-reporter=tap', 'test/**/*.test.ts'], { cwd: join(root, 'server'), encoding: 'utf8' });
const count = (k) => Number((server.stdout.match(new RegExp(`^# ${k} (\\d+)$`, 'm')) ?? [])[1]);
if (Number.isFinite(count('tests'))) {
  status.verification.serverTests = { passed: count('pass'), failed: count('fail'), total: count('tests'), command: 'npm --prefix server test' };
  if (count('fail') > 0) failed = true;
} else {
  console.error('Could not read the server test summary; server counts left unchanged.');
  failed = true;
}

status.sourceRevision = git('rev-parse', 'HEAD');
status.activeBranch = git('rev-parse', '--abbrev-ref', 'HEAD');
status.lastVerified = new Date().toISOString().slice(0, 10);
writeFileSync(file, `${JSON.stringify(status, null, 2)}\n`);
console.log(
  `App ${status.verification.appTests.passed}/${status.verification.appTests.total}, server ${status.verification.serverTests.passed}/${status.verification.serverTests.total} at ${status.sourceRevision.slice(0, 7)}`,
);
process.exit(failed ? 1 : 0);
