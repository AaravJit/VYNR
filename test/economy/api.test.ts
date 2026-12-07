import { AccountSession, type SecretStore, TOKEN_KEY } from '@/economy/account';
import { EconomyApi, EconomyApiError, economyMessage } from '@/economy/api';
import { CLAIM_WINDOW_MS, ClaimQueue, isRecognitionId, MemoryClaimStorage } from '@/economy/claims';
import { featureEnabled, parseClientFeatures, resolveEconomyEndpoint } from '@/economy/flags';

const TOKEN = 'T'.repeat(43);
const REC = 'rec_abcdefgh12345678';

function memoryStore(): SecretStore & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return {
    data,
    get: async (k) => data.get(k) ?? null,
    set: async (k, v) => {
      data.set(k, v);
    },
    remove: async (k) => {
      data.delete(k);
    },
  };
}

type Call = { url: string; method: string; headers: Record<string, string>; body: unknown };
function fakeFetch(handler: (c: Call) => { status: number; body: unknown } | Promise<{ status: number; body: unknown }>) {
  const calls: Call[] = [];
  const impl = (async (url: string, init: RequestInit) => {
    const call: Call = {
      url,
      method: String(init.method),
      headers: (init.headers ?? {}) as Record<string, string>,
      body: init.body ? JSON.parse(String(init.body)) : undefined,
    };
    calls.push(call);
    const r = await handler(call);
    return { ok: r.status >= 200 && r.status < 300, status: r.status, json: async () => r.body } as unknown as Response;
  }) as unknown as typeof fetch;
  return { impl, calls };
}

describe('economy API client', () => {
  it('sends the bearer token and idempotency key, and maps server errors to codes', async () => {
    const f = fakeFetch((c) => (c.url.endsWith('/open') ? { status: 402, body: { error: 'insufficient_vc' } } : { status: 200, body: { balance: 5 } }));
    const api = new EconomyApi({ baseUrl: 'https://api.example/', token: () => TOKEN, fetchImpl: f.impl });
    await api.me();
    expect(f.calls[0]!.url).toBe('https://api.example/v1/me');
    expect(f.calls[0]!.headers.Authorization).toBe(`Bearer ${TOKEN}`);
    await expect(api.openCrate('street', 'key-12345678')).rejects.toMatchObject({ status: 402, code: 'insufficient_vc' });
    expect(f.calls[1]!.headers['Idempotency-Key']).toBe('key-12345678');
    expect(economyMessage(new EconomyApiError(402, 'insufficient_vc'))).toMatch(/Not enough/);
  });

  it('refuses authenticated calls without an account and reports network failures as retryable', async () => {
    const api = new EconomyApi({ baseUrl: 'https://api.example', token: () => null, fetchImpl: (async () => Promise.reject(new Error('offline'))) as unknown as typeof fetch });
    await expect(api.me()).rejects.toMatchObject({ code: 'no_account' });
    const err = await api.config().catch((e: EconomyApiError) => e);
    expect(err).toBeInstanceOf(EconomyApiError);
    expect((err as EconomyApiError).retryable).toBe(true);
  });

  it('treats the pity answer for a crate without pity as null', async () => {
    const f = fakeFetch(() => ({ status: 200, body: { ok: true } }));
    const api = new EconomyApi({ baseUrl: 'https://api.example', token: () => TOKEN, fetchImpl: f.impl });
    await expect(api.pity('street')).resolves.toBeNull();
  });
});

describe('collector account', () => {
  it('creates one account for concurrent callers and keeps the token in secure storage only', async () => {
    const secrets = memoryStore();
    const f = fakeFetch(() => ({ status: 200, body: { accountId: 'acct_x', token: TOKEN } }));
    const api = new EconomyApi({ baseUrl: 'https://api.example', token: () => null, fetchImpl: f.impl });
    const s = new AccountSession(secrets, () => api);
    const [a, b] = await Promise.all([s.ensure(), s.ensure()]);
    expect(a).toBe(TOKEN);
    expect(b).toBe(TOKEN);
    expect(f.calls).toHaveLength(1);
    expect(secrets.data.get(TOKEN_KEY)).toBe(TOKEN);
    await s.forget();
    expect(secrets.data.has(TOKEN_KEY)).toBe(false);
    expect(s.getStatus()).toBe('none');
  });

  it('discards a malformed stored token', async () => {
    const secrets = memoryStore();
    secrets.data.set(TOKEN_KEY, 'bad token');
    const s = new AccountSession(secrets, () => {
      throw new Error('unused');
    });
    await s.load();
    expect(s.getToken()).toBeNull();
    expect(secrets.data.has(TOKEN_KEY)).toBe(false);
  });
});

describe('discovery claims', () => {
  function setup(handler: Parameters<typeof fakeFetch>[0], now = { t: 1_000_000 }) {
    const secrets = memoryStore();
    const f = fakeFetch(handler);
    const api = new EconomyApi({ baseUrl: 'https://api.example', token: () => TOKEN, fetchImpl: f.impl });
    const forgot = jest.fn(async () => undefined);
    const q = new ClaimQueue(secrets, () => api, async () => TOKEN, forgot, () => now.t, new MemoryClaimStorage());
    return { q, f, secrets, forgot, now };
  }

  it('cites the recognitionId and records the server’s verdict', async () => {
    const { q, f } = setup(() => ({ status: 200, body: { discoveryId: 'disc_1', vehicleId: 'v', first: true, rewardVc: 25, xp: 25, balance: 25, collectible: null, number: 1 } }));
    const state = await q.submit({ encounterId: 'e1', recognitionId: REC, vehicleId: 'toyota-corolla-e210' });
    expect(f.calls[0]!.body).toEqual({ recognitionId: REC, vehicleId: 'toyota-corolla-e210' });
    expect(state).toMatchObject({ kind: 'verified', claim: { rewardVc: 25, number: 1 } });
    expect(q.pendingCount()).toBe(0);
  });

  it('keeps a claim through network failures and retries it later, once', async () => {
    let online = false;
    const { q, f } = setup(() => (online ? { status: 200, body: { rewardVc: 25, number: 1 } } : Promise.reject(new Error('offline'))));
    expect(await q.submit({ encounterId: 'e1', recognitionId: REC, vehicleId: 'v' })).toEqual({ kind: 'pending' });
    expect(q.pendingCount()).toBe(1);
    online = true;
    await q.flush();
    expect(q.stateFor('e1')?.kind).toBe('verified');
    await q.flush();
    expect(f.calls.filter((c) => c.method === 'POST')).toHaveLength(2);
  });

  it('drops rejected and expired claims instead of retrying forever', async () => {
    const { q, now } = setup(() => ({ status: 422, body: { error: 'not_supported_by_recognition' } }));
    expect(await q.submit({ encounterId: 'e1', recognitionId: REC, vehicleId: 'v' })).toEqual({ kind: 'rejected', code: 'not_supported_by_recognition' });
    const offline = setup(() => Promise.reject(new Error('offline')), now);
    await offline.q.submit({ encounterId: 'e2', recognitionId: REC, vehicleId: 'v' });
    now.t += CLAIM_WINDOW_MS + 1;
    await offline.q.flush();
    expect(offline.q.stateFor('e2')).toEqual({ kind: 'rejected', code: 'claim_expired' });
    expect(offline.q.pendingCount()).toBe(0);
  });

  it('never sends a claim without a valid recognitionId', async () => {
    const { q, f } = setup(() => ({ status: 200, body: {} }));
    expect(await q.submit({ encounterId: 'e1', recognitionId: '../x', vehicleId: 'v' })).toEqual({ kind: 'unavailable' });
    expect(f.calls).toHaveLength(0);
    expect(isRecognitionId(REC)).toBe(true);
  });

  it('forgets a rejected token', async () => {
    const { q, forgot } = setup(() => ({ status: 401, body: { error: 'unauthorized' } }));
    await q.submit({ encounterId: 'e1', recognitionId: REC, vehicleId: 'v' });
    expect(forgot).toHaveBeenCalled();
  });
});

describe('feature flags', () => {
  it('shows a feature only when both the server and the build allow it', () => {
    const all = parseClientFeatures('economy,crates,marketplace,seasons,social,subscriptions,sharing');
    expect(featureEnabled('marketplace', ['economy', 'marketplace'], all)).toBe(true);
    expect(featureEnabled('marketplace', ['marketplace'], all)).toBe(false);
    expect(featureEnabled('marketplace', null, all)).toBe(false);
    expect(featureEnabled('marketplace', ['economy', 'marketplace'], parseClientFeatures('economy,crates'))).toBe(false);
    expect(featureEnabled('sharing', null, all)).toBe(true);
    expect([...parseClientFeatures('economy, bogus ,crates')]).toEqual(['economy', 'crates']);
    // Private alpha: an unconfigured build shows only the core economy and sharing.
    expect([...parseClientFeatures(undefined)]).toEqual(['economy', 'sharing']);
    expect(featureEnabled('crates', ['economy', 'crates'], parseClientFeatures(undefined))).toBe(false);
  });

  it('uses the recognition server for the economy unless told otherwise, and never plain http in release', () => {
    expect(resolveEconomyEndpoint({ recognition: 'https://r.example' }, false)).toBe('https://r.example');
    expect(resolveEconomyEndpoint({ economy: 'https://e.example', recognition: 'https://r.example' }, false)).toBe('https://e.example');
    expect(resolveEconomyEndpoint({ recognition: 'http://192.168.1.2:8787' }, false)).toBeNull();
    expect(resolveEconomyEndpoint({ recognition: 'http://192.168.1.2:8787' }, true)).toBe('http://192.168.1.2:8787');
    expect(resolveEconomyEndpoint({ mode: 'mock' }, true)).toBeNull();
  });
});
