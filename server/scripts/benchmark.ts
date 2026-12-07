// Real-photo recognition benchmark. See docs/BENCHMARK.md.
//
//   node scripts/benchmark.ts path/to/manifest.json --check        (free: validates the manifest and its coverage)
//   ANTHROPIC_API_KEY=... node scripts/benchmark.ts path/to/manifest.json [--limit 50] [--max-cost-usd 2] [--out results.json]
//
// Calls the paid API once per photo (twice when escalation triggers) with the
// exact production prompt and settings. Prints a Markdown summary. The run
// stops before any photo whose worst-case cost would take it past
// --max-cost-usd (default $2, the owner's daily development ceiling), because
// it calls the API directly and so bypasses the server's spend ledger.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';

import { loadConfig } from '../src/config.ts';
import { loadCatalog } from '../src/economy/catalog.ts';
import { AnthropicVisionProvider } from '../src/providers/anthropic.ts';
import { DEFAULT_ESCALATION, TieredVisionProvider } from '../src/providers/tiered.ts';
import type { VisionProvider } from '../src/providers/types.ts';
import { parseRecognizeRequest } from '../src/validation.ts';

export interface BenchItem {
  /** JPEG path relative to the manifest, already resized to at most 1024 px (the app's size). */
  file: string;
  width: number;
  height: number;
  make: string;
  model: string;
  /** Catalog generation, or null when the label is model-level only. */
  generation: string | null;
  /** e.g. "modified", "night", "rear", "partial", "rebadge", "rare", "multiple". */
  tags?: string[];
  /**
   * What a correct answer is. "vehicle" (default): this catalog car.
   * "no_vehicle": a photo with no car in it (false-positive check; make/model are ignored).
   * "unknown_vehicle": a real car that is not in the VYNR catalog; it must not be forced into a catalog entry.
   */
  expect?: 'vehicle' | 'no_vehicle' | 'unknown_vehicle';
  /** Where the photo came from and its licence (you need the right to send it to a third-party API). */
  source: string;
  license: string;
  /**
   * For a near-duplicate (re-encoded, cropped, resized or re-photographed copy
   * of another manifest photo): that photo's `file`. Byte-identical replays are
   * blocked by the server's photo hash; near-duplicates are not, so the
   * benchmark measures how often one would be accepted as the same car again.
   */
  duplicateOf?: string;
  /** What privacy-sensitive content the original scene had. Such photos must already be redacted (`redacted: true`). */
  privacy?: ('face' | 'plate')[];
  /** True when faces and plates were pixelated before the photo entered the set. */
  redacted?: boolean;
}

/** Tags with a meaning in the metrics and the coverage check. */
export const BENCH_TAGS = ['common', 'rare', 'similar-generation', 'modified', 'night', 'partial', 'rear', 'rebadge', 'multiple', 'duplicate', 'privacy'] as const;

/** Minimum photos per category before results are worth reporting (docs/BENCHMARK.md). */
export const COVERAGE_TARGETS: Record<string, number> = {
  common: 60,
  rare: 30,
  'similar-generation': 30,
  modified: 20,
  night: 20,
  partial: 20,
  no_vehicle: 30,
  unknown_vehicle: 20,
  duplicate: 20,
  privacy: 20,
};

export interface ManifestCheck {
  errors: string[];
  warnings: string[];
  coverage: Record<string, { photos: number; target: number }>;
}

/**
 * Validates a manifest without calling any API: required provenance, files
 * present, privacy photos redacted, duplicates pointing at real entries, known
 * tags, and coverage per category against COVERAGE_TARGETS.
 */
export function checkManifest(items: BenchItem[], base: string, fileExists: (p: string) => boolean = existsSync): ManifestCheck {
  const errors: string[] = [];
  const warnings: string[] = [];
  const files = new Set(items.map((i) => i.file));
  const known = new Set<string>(BENCH_TAGS);
  items.forEach((i, n) => {
    const at = `#${n} ${i.file ?? '(no file)'}`;
    if (!i.file) errors.push(`${at}: missing file`);
    else if (!fileExists(resolve(base, i.file))) errors.push(`${at}: file not found`);
    if (!i.source?.trim()) errors.push(`${at}: missing source`);
    if (!i.license?.trim()) errors.push(`${at}: missing licence; only photos you may send to a third-party API can be used`);
    if (!(i.width > 0 && i.height > 0) || Math.max(i.width, i.height) > 1024) errors.push(`${at}: width/height must be set and at most 1024 px`);
    const expect = i.expect ?? 'vehicle';
    if (expect !== 'no_vehicle' && (!i.make?.trim() || !i.model?.trim())) errors.push(`${at}: make and model are required`);
    if ((i.privacy?.length ?? 0) > 0 && i.redacted !== true) errors.push(`${at}: privacy-sensitive photo is not marked redacted; pixelate faces and plates first`);
    if (i.duplicateOf !== undefined && !files.has(i.duplicateOf)) errors.push(`${at}: duplicateOf points at a file not in the manifest`);
    if (i.duplicateOf === i.file) errors.push(`${at}: duplicateOf points at itself`);
    for (const t of i.tags ?? []) if (!known.has(t)) warnings.push(`${at}: unknown tag "${t}" (counted in the per-tag table only)`);
  });
  const count = (pred: (i: BenchItem) => boolean) => items.filter(pred).length;
  const coverage: ManifestCheck['coverage'] = {};
  for (const [cat, target] of Object.entries(COVERAGE_TARGETS)) {
    const photos =
      cat === 'no_vehicle' || cat === 'unknown_vehicle'
        ? count((i) => i.expect === cat)
        : cat === 'duplicate'
          ? count((i) => i.duplicateOf !== undefined)
          : cat === 'privacy'
            ? count((i) => (i.privacy?.length ?? 0) > 0)
            : count((i) => (i.tags ?? []).includes(cat));
    coverage[cat] = { photos, target };
    if (photos < target) warnings.push(`coverage: ${cat} has ${photos} of ${target} photos`);
  }
  return { errors, warnings, coverage };
}

export interface BenchResult {
  file: string;
  tags: string[];
  expect: 'vehicle' | 'no_vehicle' | 'unknown_vehicle';
  duplicateOf?: string;
  /** For "unknown_vehicle": whether the top answer was (wrongly) a catalog make and model. */
  forcedIntoCatalog?: boolean;
  expected: { make: string; model: string; generation: string | null };
  detected: boolean;
  top: { make: string; model: string; generation: string | null; confidence: number } | null;
  makeOk: boolean;
  modelOk: boolean;
  modelInTop3: boolean;
  generationOk: boolean | null;
  latencyMs: number;
  costMicros: number;
  calls: number;
  error: string | null;
}

const norm = (s: string | null | undefined) => (s ?? '').toLowerCase().replace(/[^a-z0-9]/g, '');

export function band(c: number): 'high' | 'medium' | 'low' {
  return c >= 0.8 ? 'high' : c >= 0.5 ? 'medium' : 'low';
}

/** Threshold the app uses to show a result as identified (src/scanner/livePolicy.ts RESULT_THRESHOLDS.identified). */
export const IDENTIFIED_CONFIDENCE = 0.7;

export interface BenchMetrics {
  photos: number;
  errors: number;
  vehiclePhotos: number;
  manufacturerAccuracy: number | null;
  modelAccuracy: number | null;
  modelInTop3: number | null;
  generationLabelled: number;
  generationAccuracy: number | null;
  /** Share of no-vehicle photos where a vehicle was reported. */
  falsePositiveRate: number | null;
  noVehiclePhotos: number;
  /** Share of catalog-car photos where no vehicle was reported. */
  falseNegativeRate: number | null;
  rareAccuracy: number | null;
  rarePhotos: number;
  partialAccuracy: number | null;
  partialPhotos: number;
  /** Generation accuracy on photos tagged similar-generation (look-alike generations of one model). */
  similarGenerationAccuracy: number | null;
  similarGenerationPhotos: number;
  /**
   * Near-duplicate photos that would be accepted again: identified (at the app's
   * threshold) as the same make and model as the photo they copy. Byte-identical
   * copies are refused by the server; these are not.
   */
  nearDuplicateReplayRate: number | null;
  nearDuplicatePhotos: number;
  /** Share of not-in-catalog cars that were NOT forced into a catalog make and model. */
  unknownHandledRate: number | null;
  unknownPhotos: number;
  modifiedAccuracy: number | null;
  modifiedPhotos: number;
  nightAccuracy: number | null;
  nightPhotos: number;
  /** Wrong answers shown as identified (confidence at or above the app threshold). */
  confidentErrorRate: number | null;
  latencyP50Ms: number | null;
  latencyP95Ms: number | null;
  escalationRate: number | null;
  totalCostUsd: number;
  /** Total spend divided by correct identifications the app would show as identified. */
  costPerSuccessfulDiscoveryUsd: number | null;
}

/** Aggregates results into the metrics tracked in docs/BENCHMARK.md. Never estimates: a metric with no photos is null. */
export function computeMetrics(results: BenchResult[]): BenchMetrics {
  const ratio = (k: number, d: number) => (d ? k / d : null);
  const ok = results.filter((r) => !r.error);
  const cars = ok.filter((r) => r.expect === 'vehicle');
  const negatives = ok.filter((r) => r.expect === 'no_vehicle');
  const unknown = ok.filter((r) => r.expect === 'unknown_vehicle');
  const gen = cars.filter((r) => r.generationOk !== null);
  const byFile = new Map(ok.map((r) => [r.file, r]));
  const dups = ok.filter((r) => r.duplicateOf !== undefined && byFile.has(r.duplicateOf));
  const sameCar = (a: BenchResult, b: BenchResult) => !!a.top && !!b.top && norm(a.top.make) === norm(b.top.make) && norm(a.top.model) === norm(b.top.model);
  const similar = cars.filter((r) => r.tags.includes('similar-generation') && r.generationOk !== null);
  const tagged = (t: string) => cars.filter((r) => r.tags.includes(t));
  const lat = ok.map((r) => r.latencyMs).sort((a, b) => a - b);
  const q = (p: number) => (lat.length ? lat[Math.min(lat.length - 1, Math.floor(p * lat.length))]! : null);
  const cost = results.reduce((s, r) => s + r.costMicros, 0) / 1e6;
  const shownIdentified = ok.filter((r) => r.top && r.top.confidence >= IDENTIFIED_CONFIDENCE);
  const successes = cars.filter((r) => r.modelOk && r.top && r.top.confidence >= IDENTIFIED_CONFIDENCE).length;
  const confidentWrong = shownIdentified.filter((r) => r.expect !== 'vehicle' || !r.modelOk).length;
  return {
    photos: results.length,
    errors: results.length - ok.length,
    vehiclePhotos: cars.length,
    manufacturerAccuracy: ratio(cars.filter((r) => r.makeOk).length, cars.length),
    modelAccuracy: ratio(cars.filter((r) => r.modelOk).length, cars.length),
    modelInTop3: ratio(cars.filter((r) => r.modelInTop3).length, cars.length),
    generationLabelled: gen.length,
    generationAccuracy: ratio(gen.filter((r) => r.generationOk).length, gen.length),
    falsePositiveRate: ratio(negatives.filter((r) => r.detected).length, negatives.length),
    noVehiclePhotos: negatives.length,
    falseNegativeRate: ratio(cars.filter((r) => !r.detected).length, cars.length),
    rareAccuracy: ratio(tagged('rare').filter((r) => r.modelOk).length, tagged('rare').length),
    rarePhotos: tagged('rare').length,
    partialAccuracy: ratio(tagged('partial').filter((r) => r.modelOk).length, tagged('partial').length),
    partialPhotos: tagged('partial').length,
    similarGenerationAccuracy: ratio(similar.filter((r) => r.generationOk).length, similar.length),
    similarGenerationPhotos: similar.length,
    nearDuplicateReplayRate: ratio(
      dups.filter((r) => r.top && r.top.confidence >= IDENTIFIED_CONFIDENCE && sameCar(r, byFile.get(r.duplicateOf!)!)).length,
      dups.length,
    ),
    nearDuplicatePhotos: dups.length,
    unknownHandledRate: ratio(unknown.filter((r) => !r.forcedIntoCatalog).length, unknown.length),
    unknownPhotos: unknown.length,
    modifiedAccuracy: ratio(tagged('modified').filter((r) => r.modelOk).length, tagged('modified').length),
    modifiedPhotos: tagged('modified').length,
    nightAccuracy: ratio(tagged('night').filter((r) => r.modelOk).length, tagged('night').length),
    nightPhotos: tagged('night').length,
    confidentErrorRate: ratio(confidentWrong, shownIdentified.length),
    latencyP50Ms: q(0.5),
    latencyP95Ms: q(0.95),
    escalationRate: ratio(ok.filter((r) => r.calls > 1).length, ok.length),
    totalCostUsd: cost,
    costPerSuccessfulDiscoveryUsd: successes ? cost / successes : null,
  };
}

export function summarise(results: BenchResult[]): string {
  const m = computeMetrics(results);
  const p = (v: number | null, n?: number) => (v === null ? 'n/a' : `${(100 * v).toFixed(1)}%${n !== undefined ? ` (${n})` : ''}`);
  const headline = [
    `| Metric | Result |`,
    `| --- | --- |`,
    `| Photos | ${m.photos} (${m.errors} errors) |`,
    `| Manufacturer accuracy | ${p(m.manufacturerAccuracy, m.vehiclePhotos)} |`,
    `| Model accuracy | ${p(m.modelAccuracy, m.vehiclePhotos)} |`,
    `| Generation accuracy | ${p(m.generationAccuracy, m.generationLabelled)} |`,
    `| False-positive rate (no-vehicle photos) | ${p(m.falsePositiveRate, m.noVehiclePhotos)} |`,
    `| False-negative rate (car photos with no vehicle found) | ${p(m.falseNegativeRate, m.vehiclePhotos)} |`,
    `| Rare cars (model accuracy) | ${p(m.rareAccuracy, m.rarePhotos)} |`,
    `| Look-alike generations (generation accuracy) | ${p(m.similarGenerationAccuracy, m.similarGenerationPhotos)} |`,
    `| Partial vehicles (model accuracy) | ${p(m.partialAccuracy, m.partialPhotos)} |`,
    `| Near-duplicates accepted again | ${p(m.nearDuplicateReplayRate, m.nearDuplicatePhotos)} |`,
    `| Unknown vehicles not forced into the catalog | ${p(m.unknownHandledRate, m.unknownPhotos)} |`,
    `| Modified vehicles (model accuracy) | ${p(m.modifiedAccuracy, m.modifiedPhotos)} |`,
    `| Night (model accuracy) | ${p(m.nightAccuracy, m.nightPhotos)} |`,
    `| Wrong answers shown as identified | ${p(m.confidentErrorRate)} |`,
    `| Escalation frequency | ${p(m.escalationRate)} |`,
    `| Cost per successful discovery | ${m.costPerSuccessfulDiscoveryUsd === null ? 'n/a' : `$${m.costPerSuccessfulDiscoveryUsd.toFixed(4)}`} |`,
    '',
    '## Detail',
    '',
  ];
  return headline.join('\n') + summariseDetail(results);
}

function summariseDetail(results: BenchResult[]): string {
  const n = results.length;
  const pct = (k: number, d: number) => (d ? `${((100 * k) / d).toFixed(1)}%` : 'n/a');
  const ok = results.filter((r) => !r.error && r.expect === 'vehicle');
  const genLabelled = ok.filter((r) => r.generationOk !== null);
  const lat = ok.map((r) => r.latencyMs).sort((a, b) => a - b);
  const q = (p: number) => (lat.length ? lat[Math.min(lat.length - 1, Math.floor(p * lat.length))] : 0);
  const cost = results.reduce((s, r) => s + r.costMicros, 0) / 1e6;
  const lines = [
    `| Metric | Result |`,
    `| --- | --- |`,
    `| Photos | ${n} (${n - ok.length} errors) |`,
    `| Vehicle detected | ${pct(ok.filter((r) => r.detected).length, ok.length)} |`,
    `| Top-1 make | ${pct(ok.filter((r) => r.makeOk).length, ok.length)} |`,
    `| Top-1 make + model | ${pct(ok.filter((r) => r.modelOk).length, ok.length)} |`,
    `| Model in top 3 | ${pct(ok.filter((r) => r.modelInTop3).length, ok.length)} |`,
    `| Generation (where labelled, ${genLabelled.length}) | ${pct(genLabelled.filter((r) => r.generationOk).length, genLabelled.length)} |`,
    `| Latency p50 / p95 | ${q(0.5)} ms / ${q(0.95)} ms |`,
    `| Escalated to second model | ${pct(ok.filter((r) => r.calls > 1).length, ok.length)} |`,
    `| Total cost | $${cost.toFixed(4)} (≈ $${n ? ((cost / n) * 1000).toFixed(2) : '0'} per 1,000) |`,
    '',
    `Reliability by self-reported confidence band (top-1 make + model accuracy):`,
    '',
    `| Band | Photos | Accuracy |`,
    `| --- | --- | --- |`,
  ];
  for (const b of ['high', 'medium', 'low'] as const) {
    const inBand = ok.filter((r) => r.top && band(r.top.confidence) === b);
    lines.push(`| ${b} | ${inBand.length} | ${pct(inBand.filter((r) => r.modelOk).length, inBand.length)} |`);
  }
  const tags = [...new Set(ok.flatMap((r) => r.tags))].sort();
  if (tags.length) {
    lines.push('', `By tag (top-1 make + model):`, '', `| Tag | Photos | Accuracy |`, `| --- | --- | --- |`);
    for (const t of tags) {
      const inTag = ok.filter((r) => r.tags.includes(t));
      lines.push(`| ${t} | ${inTag.length} | ${pct(inTag.filter((r) => r.modelOk).length, inTag.length)} |`);
    }
  }
  const misses = ok.filter((r) => !r.modelOk).slice(0, 15);
  if (misses.length) {
    lines.push('', 'Misses (first 15):', '');
    for (const m of misses) {
      const got = m.top ? `${m.top.make} ${m.top.model} ${m.top.generation ?? ''} (${band(m.top.confidence)})` : 'no vehicle';
      lines.push(`- ${m.file}: expected ${m.expected.make} ${m.expected.model} ${m.expected.generation ?? ''}, got ${got}`);
    }
  }
  return lines.join('\n');
}

export async function runOne(
  provider: VisionProvider,
  item: BenchItem,
  base: string,
  maxEdge: number,
  inCatalog: (make: string, model: string) => boolean = () => false,
): Promise<BenchResult> {
  const expected = { make: item.make, model: item.model, generation: item.generation };
  const expect = item.expect ?? 'vehicle';
  const started = Date.now();
  const empty = { detected: false, top: null, makeOk: false, modelOk: false, modelInTop3: false, generationOk: null };
  try {
    const bytes = readFileSync(resolve(base, item.file));
    const image = parseRecognizeRequest(
      { image: bytes.toString('base64'), width: item.width, height: item.height },
      { maxImageBytes: 2_000_000, maxImageEdge: maxEdge },
    );
    const { response, calls } = await provider.identify(image, AbortSignal.timeout(60_000));
    const top = response.candidates[0] ?? null;
    const same = (c: { make: string; model: string }) => norm(c.make) === norm(item.make) && norm(c.model) === norm(item.model);
    return {
      file: item.file,
      tags: item.tags ?? [],
      expect,
      ...(item.duplicateOf !== undefined ? { duplicateOf: item.duplicateOf } : {}),
      ...(expect === 'unknown_vehicle' ? { forcedIntoCatalog: !!top && response.vehicleDetected && inCatalog(top.make, top.model) } : {}),
      expected,
      detected: response.vehicleDetected,
      top,
      makeOk: !!top && norm(top.make) === norm(item.make),
      modelOk: !!top && same(top),
      modelInTop3: response.candidates.slice(0, 3).some(same),
      generationOk: item.generation === null ? null : !!top && same(top) && norm(top.generation) === norm(item.generation),
      latencyMs: Date.now() - started,
      costMicros: calls.reduce((s, c) => s + c.costMicros, 0),
      calls: calls.length,
      error: null,
    };
  } catch (e) {
    const costMicros = (e as { costMicros?: number }).costMicros ?? 0;
    return { file: item.file, tags: item.tags ?? [], expect, expected, ...empty, latencyMs: Date.now() - started, costMicros, calls: 0, error: String(e) };
  }
}

async function main() {
  const args = process.argv.slice(2);
  const manifestPath = args.find((a) => !a.startsWith('--'));
  if (!manifestPath) throw new Error('Usage: node scripts/benchmark.ts manifest.json [--limit N] [--out results.json]');
  const limit = Number(args[args.indexOf('--limit') + 1]) || Infinity;
  const out = args.includes('--out') ? args[args.indexOf('--out') + 1] : null;
  const all = JSON.parse(readFileSync(manifestPath, 'utf8')) as BenchItem[];
  const check = checkManifest(all, dirname(resolve(manifestPath)));
  for (const w of check.warnings) console.error(`warning: ${w}`);
  for (const e of check.errors) console.error(`error: ${e}`);
  if (args.includes('--check')) {
    console.log(JSON.stringify(check.coverage, null, 2));
    process.exit(check.errors.length ? 1 : 0);
  }
  if (check.errors.length) throw new Error('Fix the manifest errors above before spending on a run (use --check).');
  const items = all.slice(0, limit);
  const maxCostUsd = args.includes('--max-cost-usd') ? Number(args[args.indexOf('--max-cost-usd') + 1]) : 2;
  if (!(maxCostUsd > 0)) throw new Error('--max-cost-usd must be a positive number.');
  const config = loadConfig();
  if (!config.anthropicApiKey) throw new Error('ANTHROPIC_API_KEY is required.');
  const opts = { apiKey: config.anthropicApiKey, maxImageEdge: config.maxImageEdge };
  const fast = new AnthropicVisionProvider({ ...opts, model: config.model, style: 'fast', maxTokens: config.maxOutputTokens });
  const careful = config.escalationModel
    ? new AnthropicVisionProvider({ ...opts, model: config.escalationModel, style: 'careful', maxTokens: config.escalationMaxOutputTokens })
    : null;
  const provider = new TieredVisionProvider(fast, careful, { ...DEFAULT_ESCALATION, minConfidence: config.escalateBelow });
  const base = dirname(resolve(manifestPath));
  const catalog = loadCatalog();
  const known = new Set(
    catalog.vehicles.map((v) => `${norm(catalog.manufacturer(v.manufacturerId)?.name)}|${norm(v.model)}`),
  );
  const inCatalog = (make: string, model: string) => known.has(`${norm(make)}|${norm(model)}`);
  const results: BenchResult[] = [];
  let spentMicros = 0;
  for (const item of items) {
    if (spentMicros + provider.worstCaseMicros > maxCostUsd * 1e6) {
      process.stderr.write(`Stopping: the next photo could take spend past $${maxCostUsd} (${results.length} of ${items.length} done).\n`);
      break;
    }
    // Sequential on purpose: realistic latency and no burst against rate limits.
    const r = await runOne(provider, item, base, config.maxImageEdge, inCatalog);
    results.push(r);
    spentMicros += r.costMicros;
    process.stderr.write(`${r.modelOk ? '✓' : r.error ? '!' : '✗'} ${item.file}\n`);
  }
  if (out) {
    const record = { ranAt: new Date().toISOString(), model: config.model, escalation: config.escalationModel, metrics: computeMetrics(results), results };
    writeFileSync(out, JSON.stringify(record, null, 2));
  }
  console.log(`# Benchmark: ${config.model}${config.escalationModel ? ` → ${config.escalationModel}` : ''}\n`);
  console.log(summarise(results));
}

if (import.meta.url === `file://${process.argv[1]}`) await main();
