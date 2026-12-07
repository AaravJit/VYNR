import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const root = join(__dirname, '..');
const status = JSON.parse(readFileSync(join(root, 'PROJECT_STATUS.json'), 'utf8'));
const schema = JSON.parse(readFileSync(join(root, 'docs/project-status.schema.json'), 'utf8'));
const readme = readFileSync(join(root, 'README.md'), 'utf8');

describe('PROJECT_STATUS.json', () => {
  it('has every required section and uses the documented status vocabulary', () => {
    for (const k of schema.required) expect(status).toHaveProperty(k);
    const allowed: string[] = schema.$defs.status.enum;
    for (const f of status.features) {
      expect(allowed).toContain(f.implementation);
      expect(allowed).toContain(f.verification);
      expect(typeof f.deviceVerified).toBe('boolean');
      for (const p of f.files) expect([p, existsSync(join(root, p))]).toEqual([p, true]);
    }
    expect(status.sourceRevision).toMatch(/^[0-9a-f]{40}$/);
  });

  it('never claims device, production or deployment verification that has not happened', () => {
    // Update these only after the real check has been done and recorded.
    expect(status.features.filter((f: { deviceVerified: boolean }) => f.deviceVerified)).toEqual([]);
    expect(status.features.filter((f: { productionVerified: boolean }) => f.productionVerified)).toEqual([]);
    expect(status.deployment.backendDeployed).toBe(false);
    expect(status.verification.physicalDevice.status).toBe('not run');
  });

  it('separates the eight verification levels and claims none that have not happened', () => {
    const levels: string[] = schema.properties.features.items.properties.levels.required;
    expect(levels).toEqual(['implemented', 'unitTested', 'integrationTested', 'nativeBuilt', 'deviceVerified', 'liveApiVerified', 'deployed', 'productionReady']);
    for (const f of status.features) {
      expect(Object.keys(f.levels).sort()).toEqual([...levels].sort());
      // Update only after a real native build, device run, live API call or deployment is recorded.
      for (const k of ['nativeBuilt', 'deviceVerified', 'liveApiVerified', 'deployed', 'productionReady']) expect([f.id, k, f.levels[k]]).toEqual([f.id, k, false]);
      if (f.levels.integrationTested) expect([f.id, f.levels.unitTested]).toEqual([f.id, true]);
    }
  });

  it('contains no credentials or personal data', () => {
    const text = JSON.stringify(status);
    expect(text).not.toMatch(/sk-ant-|Bearer [A-Za-z0-9]|@[a-z0-9-]+\.(com|net|org)|BEGIN [A-Z ]*PRIVATE KEY/i);
  });

  // Compares totals, not passes: this test is itself counted, so comparing passes
  // would keep a recorded failure alive on every re-measure. A failing run makes
  // `npm run status:update` exit non-zero instead.
  it('matches the README test counts', () => {
    expect(readme).toContain(`${status.verification.appTests.total} app tests`);
    expect(readme).toContain(`${status.verification.serverTests.total} server tests`);
  });
});
