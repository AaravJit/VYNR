import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, describe, it } from 'node:test';

import { type BenchItem, checkManifest, computeMetrics, COVERAGE_TARGETS, runOne, summarise } from '../scripts/benchmark.ts';
import { FakeProvider, jpegWithExif } from './helpers.ts';

const dir = mkdtempSync(join(tmpdir(), 'vynr-bench-'));
writeFileSync(join(dir, 'car.jpg'), jpegWithExif());
after(() => rmSync(dir, { recursive: true, force: true }));

const item = (make: string, model: string, generation: string | null): BenchItem => ({
  file: 'car.jpg',
  width: 800,
  height: 600,
  make,
  model,
  generation,
  tags: ['test'],
  source: 'fixture',
  license: 'CC0',
});

describe('benchmark harness', () => {
  it('scores make, model, top-3 and generation, ignoring case and punctuation', async () => {
    const provider = new FakeProvider();
    const hit = await runOne(provider, item('porsche', '911', '992'), dir, 1280);
    assert.equal(hit.error, null);
    assert.equal(hit.makeOk, true);
    assert.equal(hit.modelOk, true);
    assert.equal(hit.modelInTop3, true);
    const wrong = await runOne(provider, item('Toyota', 'Corolla', null), dir, 1280);
    assert.equal(wrong.modelOk, false);
    assert.equal(wrong.generationOk, null);
    assert.ok(wrong.costMicros > 0);
  });

  it('records errors without throwing and summarises', async () => {
    const missing = await runOne(new FakeProvider(), { ...item('A', 'B', null), file: 'nope.jpg' }, dir, 1280);
    assert.ok(missing.error);
    const md = summarise([missing]);
    assert.match(md, /Photos \| 1 \(1 errors\)/);
  });
});

describe('benchmark metrics', () => {
  it('measures false positives, unknown handling, night, modified and cost per successful discovery', async () => {
    const provider = new FakeProvider();
    const hit = await runOne(provider, { ...item('Porsche', '911', '992'), tags: ['night', 'modified'] }, dir, 1280);
    const negative = await runOne(provider, { ...item('', '', null), expect: 'no_vehicle' }, dir, 1280);
    const unknown = await runOne(provider, { ...item('Rimac', 'Nevera', null), expect: 'unknown_vehicle' }, dir, 1280, (make) => make === 'Porsche');
    const m = computeMetrics([hit, negative, unknown]);
    assert.equal(m.vehiclePhotos, 1);
    assert.equal(m.modelAccuracy, 1);
    assert.equal(m.generationAccuracy, 1);
    assert.equal(m.falsePositiveRate, 1, 'the fake always reports a car, so the no-vehicle photo is a false positive');
    assert.equal(m.unknownHandledRate, 0, 'the fake forced the unknown car into a catalog make');
    assert.equal(m.nightAccuracy, 1);
    assert.equal(m.modifiedAccuracy, 1);
    assert.equal(m.escalationRate, 0);
    assert.ok(Math.abs(m.costPerSuccessfulDiscoveryUsd! - (3 * 400) / 1e6) < 1e-12);
    assert.equal(m.confidentErrorRate, 2 / 3);
    assert.match(summarise([hit, negative, unknown]), /False-positive rate/);
  });

  it('reports n/a rather than inventing numbers when a category has no photos', () => {
    const m = computeMetrics([]);
    assert.equal(m.modelAccuracy, null);
    assert.equal(m.falsePositiveRate, null);
    assert.equal(m.costPerSuccessfulDiscoveryUsd, null);
    assert.match(summarise([]), /n\/a/);
  });
});

describe('Prompt 5 benchmark preparation', () => {
  it('validates a manifest without calling any API', () => {
    const base = '/bench';
    const exists = (p: string) => !p.endsWith('missing.jpg');
    const ok = { ...item('Toyota', 'Corolla', 'E210'), file: 'a.jpg', tags: ['common'] };
    const check = checkManifest(
      [
        ok,
        { ...ok, file: 'missing.jpg' },
        { ...ok, file: 'b.jpg', license: '' },
        { ...ok, file: 'c.jpg', privacy: ['plate'] },
        { ...ok, file: 'd.jpg', duplicateOf: 'nope.jpg' },
        { ...ok, file: 'e.jpg', width: 4000 },
        { ...ok, file: 'f.jpg', tags: ['sunset'] },
      ],
      base,
      exists,
    );
    assert.deepEqual(
      check.errors.map((e) => e.replace(/^#\d+ /, '')),
      [
        'missing.jpg: file not found',
        'b.jpg: missing licence; only photos you may send to a third-party API can be used',
        'c.jpg: privacy-sensitive photo is not marked redacted; pixelate faces and plates first',
        'd.jpg: duplicateOf points at a file not in the manifest',
        'e.jpg: width/height must be set and at most 1024 px',
      ],
    );
    assert.ok(check.warnings.some((w) => w.includes('unknown tag "sunset"')));
    assert.equal(check.coverage.common!.photos, 6, 'f.jpg is tagged sunset, not common');
    assert.ok(check.warnings.includes('coverage: night has 0 of 20 photos'));
  });

  it('ships a template that covers every category and is valid apart from the missing photos', () => {
    const template = JSON.parse(readFileSync(new URL('../../docs/benchmark-manifest.template.json', import.meta.url), 'utf8')) as BenchItem[];
    const check = checkManifest(template, '/bench', () => true);
    assert.deepEqual(check.errors, []);
    for (const [cat, { photos }] of Object.entries(check.coverage)) assert.ok(photos >= 1, `template has an example for ${cat}`);
    assert.deepEqual(Object.keys(COVERAGE_TARGETS).sort(), Object.keys(check.coverage).sort());
  });

  it('measures false negatives, look-alike generations, partial and rare cars, and near-duplicate replays', async () => {
    const provider = new FakeProvider();
    const original = await runOne(provider, { ...item('Porsche', '911', '992'), tags: ['rare', 'similar-generation'] }, dir, 1280);
    const copy = await runOne(provider, { ...item('Porsche', '911', '992'), duplicateOf: 'car.jpg', tags: ['duplicate'] }, dir, 1280);
    // Both fixtures read car.jpg; give the original its own name, as a real manifest would.
    original.file = 'original.jpg';
    copy.duplicateOf = 'original.jpg';
    provider.impl = async () => ({ vehicleDetected: false, candidates: [], notes: null });
    const missed = await runOne(provider, { ...item('Porsche', '911', '992'), tags: ['partial'] }, dir, 1280);
    const m = computeMetrics([original, copy, missed]);
    assert.equal(m.falseNegativeRate, 1 / 3);
    assert.equal(m.rareAccuracy, 1);
    assert.equal(m.similarGenerationAccuracy, 1);
    assert.equal(m.partialAccuracy, 0);
    assert.equal(m.nearDuplicatePhotos, 1);
    assert.equal(m.nearDuplicateReplayRate, 1, 'a near-duplicate identified as the same car would earn again');
    assert.match(summarise([original, copy, missed]), /Near-duplicates accepted again/);
  });
});
