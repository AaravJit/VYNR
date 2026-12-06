import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, describe, it } from 'node:test';

import { type BenchItem, computeMetrics, runOne, summarise } from '../scripts/benchmark.ts';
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
