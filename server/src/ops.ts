import { timingSafeEqual } from 'node:crypto';
import type { IncomingMessage } from 'node:http';

import type { ServerConfig } from './config.ts';

/**
 * In-process operational metrics. Holds counts and durations only: no image
 * data, install ids, IPs, accounts or answers. Exposed to the operator through
 * `GET /v1/ops/status` (bearer OPS_TOKEN) so latency, escalation and cost can
 * be watched without a paid monitoring service.
 */
export class Metrics {
  private latencies: number[] = [];
  private readonly window: number;
  private counts = { recognitions: 0, cacheHits: 0, escalations: 0, noVehicle: 0, upstreamErrors: 0, budgetRefusals: 0, rateLimited: 0 };
  private costMicros = 0;
  private modelCalls = 0;
  readonly startedAt: number;

  constructor(now: number, window = 500) {
    this.window = window;
    this.startedAt = now;
  }

  /** One answered recognition that reached the model (not a cache hit). */
  recordModelAnswer(ms: number, calls: { costMicros: number }[], vehicleDetected: boolean): void {
    this.counts.recognitions += 1;
    this.latencies.push(ms);
    if (this.latencies.length > this.window) this.latencies.shift();
    if (calls.length > 1) this.counts.escalations += 1;
    if (!vehicleDetected) this.counts.noVehicle += 1;
    this.modelCalls += calls.length;
    this.costMicros += calls.reduce((a, c) => a + c.costMicros, 0);
  }

  recordCacheHit(): void {
    this.counts.cacheHits += 1;
  }

  recordUpstreamError(costMicros: number): void {
    this.counts.upstreamErrors += 1;
    this.costMicros += costMicros;
  }

  recordBudgetRefusal(): void {
    this.counts.budgetRefusals += 1;
  }

  recordRateLimited(): void {
    this.counts.rateLimited += 1;
  }

  snapshot() {
    const sorted = [...this.latencies].sort((a, b) => a - b);
    const pct = (p: number) => (sorted.length ? sorted[Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length))]! : null);
    const answered = this.counts.recognitions;
    return {
      ...this.counts,
      modelCalls: this.modelCalls,
      escalationRate: answered ? this.counts.escalations / answered : null,
      costUsdSinceStart: this.costMicros / 1e6,
      costUsdPerModelAnswer: answered ? this.costMicros / 1e6 / answered : null,
      latencyMs: { samples: sorted.length, p50: pct(50), p95: pct(95), max: sorted.length ? sorted[sorted.length - 1]! : null },
    };
  }
}

/** Constant-time check of the operator token. Without OPS_TOKEN configured, operator routes do not exist. */
export function isOperator(req: IncomingMessage, opsToken: string | null): boolean {
  if (!opsToken) return false;
  const h = req.headers.authorization;
  if (typeof h !== 'string' || !h.startsWith('Bearer ')) return false;
  const given = Buffer.from(h.slice(7));
  const expected = Buffer.from(opsToken);
  return given.length === expected.length && timingSafeEqual(given, expected);
}

/** The development spend ceiling the owner set. Raising it needs SPEND_LIMIT_OWNER_APPROVED=yes. */
export const OWNER_DAILY_SPEND_CEILING_USD = 2;

/**
 * Checks a configuration before the server accepts traffic. Errors stop the
 * process; warnings are logged. Production (NODE_ENV=production) is stricter:
 * persistent state files, an explicit proxy setting and a strong operator token.
 */
export function checkConfig(config: ServerConfig, env: NodeJS.ProcessEnv): { errors: string[]; warnings: string[] } {
  const errors: string[] = [];
  const warnings: string[] = [];
  const production = env.NODE_ENV === 'production';
  if (!config.anthropicApiKey) errors.push('ANTHROPIC_API_KEY is not set.');
  if (config.dailySpendUsd > OWNER_DAILY_SPEND_CEILING_USD && env.SPEND_LIMIT_OWNER_APPROVED !== 'yes') {
    errors.push(
      `DAILY_SPEND_LIMIT_USD=${config.dailySpendUsd} is above the owner's $${OWNER_DAILY_SPEND_CEILING_USD}/day ceiling. Set SPEND_LIMIT_OWNER_APPROVED=yes only with the owner's written approval.`,
    );
  }
  if (config.monthlySpendUsd < config.dailySpendUsd) warnings.push('MONTHLY_SPEND_LIMIT_USD is below the daily limit, so the monthly limit governs.');
  if (config.opsToken !== null && config.opsToken.length < 32) errors.push('OPS_TOKEN must be at least 32 characters.');
  if (config.features.has('subscriptions')) warnings.push('The subscriptions flag is on, but store billing is not configured: every purchase is refused.');
  if (production) {
    if (config.stateFile === ':memory:' || config.economyStateFile === ':memory:') errors.push('In production, STATE_FILE and ECONOMY_STATE_FILE must be files on a persistent volume.');
    if (env.TRUST_PROXY === undefined) errors.push('In production, set TRUST_PROXY explicitly (1 behind a reverse proxy that appends X-Forwarded-For, otherwise 0).');
    if (!config.opsToken) warnings.push('OPS_TOKEN is not set, so /v1/ops/status is disabled.');
  }
  return { errors, warnings };
}
