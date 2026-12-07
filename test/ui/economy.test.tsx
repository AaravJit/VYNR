/**
 * Economy screens against a fake VYNR server: the app shows what the server
 * says, sends idempotency keys and expected prices, recovers interrupted crate
 * openings, and shows nothing half-working when a feature is off.
 */
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { catalog } from '@/catalog';
import { migrate } from '@/db/migrations';
import { GAME_CONFIG } from '@/domain/config';
import { AppProvider } from '@/state/AppProvider';
import { AppStore } from '@/state/appStore';

import { idFactory } from '../helpers/fixtures';
import { NodeSqlDriver } from '../helpers/nodeDriver';

const mockRouter = { push: jest.fn(), replace: jest.fn(), back: jest.fn(), canGoBack: () => true, dismissTo: jest.fn(), navigate: jest.fn() };
let mockParams: Record<string, string> = {};
jest.mock('expo-router', () => ({
  router: mockRouter,
  useLocalSearchParams: () => mockParams,
  useFocusEffect: () => undefined,
  useIsFocused: () => true,
}));
jest.mock('@/db/expoDriver', () => ({ ExpoSqlDriver: { open: jest.fn() } }));
jest.mock('@/services/sound', () => ({ playSound: jest.fn() }));
jest.mock('expo-crypto', () => ({ ...jest.requireActual('expo-crypto'), randomUUID: () => jest.requireActual('crypto').randomUUID() }));

type Req = { method: string; path: string; headers: Record<string, string>; body: unknown };
const mockRequests: Req[] = [];
let mockHandler: (r: Req) => { status: number; body: unknown } = () => ({ status: 404, body: { error: 'not_found' } });

jest.mock('@/economy/runtime', () => {
  const actual = jest.requireActual('@/economy/runtime');
  const data = new Map<string, string>([['vynr.economy.token.v1', 'T'.repeat(43)]]);
  const secrets = {
    get: async (k: string) => data.get(k) ?? null,
    set: async (k: string, v: string) => void data.set(k, v),
    remove: async (k: string) => void data.delete(k),
  };
  const fetchImpl = async (url: string, init: { method: string; headers: Record<string, string>; body?: string }) => {
    const req = { method: init.method, path: url.replace('https://api.test', ''), headers: init.headers, body: init.body ? JSON.parse(init.body) : undefined };
    mockRequests.push(req);
    const r = mockHandler(req);
    return { ok: r.status < 300, status: r.status, json: async () => r.body };
  };
  const { parseClientFeatures } = jest.requireActual('@/economy/flags');
  return {
    ...actual,
    economy: new actual.EconomyRuntime({ endpoint: 'https://api.test', secrets, clientFeatures: parseClientFeatures('economy,crates,marketplace,seasons,social,subscriptions,sharing'), fetchImpl }),
  };
});

const { economy } = require('@/economy/runtime') as typeof import('@/economy/runtime');

const CAR = catalog.vehicles.find((v) => v.rarity === 'rare')!;
const CONFIG = {
  features: ['economy', 'crates', 'marketplace', 'seasons', 'social'],
  catalogVersion: 'test',
  crates: [
    {
      id: 'street',
      name: 'Street crate',
      description: 'Everyday cars.',
      priceVc: 240,
      availableUntil: null,
      odds: {
        crateId: 'street',
        rarities: [
          { rarity: 'common', probability: 0.7, vehicles: 10 },
          { rarity: 'rare', probability: 0.3, vehicles: 1 },
        ],
        items: [{ vehicleId: CAR.id, rarity: 'rare', probability: 0.3 }],
        pity: { minRarity: 'rare', after: 10 },
      },
    },
  ],
  showroomVc: { common: 180, uncommon: 360, rare: 900, exotic: 2600, legendary: 7500 },
  scrapVc: { common: 10, uncommon: 20, rare: 50, exotic: 150, legendary: 400 },
  discoveryVc: { common: 25, uncommon: 45, rare: 90, exotic: 180, legendary: 350 },
  market: { feeRate: 0.05, priceBounds: { common: { min: 20, max: 600 }, uncommon: { min: 40, max: 1200 }, rare: { min: 100, max: 3000 }, exotic: { min: 300, max: 9000 }, legendary: { min: 800, max: 25000 } }, tradeHoldMs: 86400000 },
  cosmetics: [],
  seasons: [],
  achievements: [],
  black: { benefits: ['Premium garage environments and scanner skins'], products: {}, available: false },
};
const ME = { balance: 500, stats: { discoveries: 3, distinctVehicles: 3, distinctMakes: 2, distinctCountries: 1, xp: 300, owned: 3, ownedDistinctVehicles: 3, ownedDistinctMakes: 2, catalogSize: catalog.vehicles.length }, black: false, trade: { eligible: true, reason: null }, cosmetics: [] };
const OPENING = { openingId: 'open_abcdefgh1234', crateId: 'street', rarity: 'rare', pityApplied: false, duplicate: false, balance: 260, collectible: { id: 'vc_abcdefgh1234', vehicleId: CAR.id, serial: 7, colour: 'Midnight', edition: 'standard', origin: 'unboxed', acquiredAt: 1, createdAt: 1 } };

function server(overrides: Record<string, (r: Req) => { status: number; body: unknown }> = {}) {
  mockHandler = (r) => {
    const route = `${r.method} ${r.path.split('?')[0]}`;
    if (overrides[route]) return overrides[route]!(r);
    if (route === 'GET /v1/config') return { status: 200, body: CONFIG };
    if (route === 'GET /v1/me') return { status: 200, body: ME };
    if (route === 'GET /v1/crates/openings/unseen') return { status: 200, body: [] };
    if (route === 'GET /v1/crates/street/pity') return { status: 200, body: { minRarity: 'rare', after: 10, openedSince: 4 } };
    if (route === 'POST /v1/crates/street/open') return { status: 200, body: OPENING };
    if (route.startsWith('POST /v1/crates/openings/')) return { status: 200, body: { ok: true } };
    if (route === 'GET /v1/market/listings') return { status: 200, body: [{ id: 'lst_abcdefgh1234', collectibleId: 'vc_x1234567890', vehicleId: CAR.id, rarity: 'rare', price: 300, status: 'active', seller: null, createdAt: 1, serial: 3, colour: 'Red', origin: 'discovered' }] };
    if (route === 'GET /v1/market/mine' || route === 'GET /v1/watchlist' || route === 'GET /v1/wishlist') return { status: 200, body: [] };
    if (route === 'POST /v1/market/listings/lst_abcdefgh1234/buy') return { status: 200, body: { collectible: OPENING.collectible, price: 300, balance: 200 } };
    return { status: 404, body: { error: 'not_found' } };
  };
}

async function readyStore(): Promise<AppStore> {
  const driver = NodeSqlDriver.open(':memory:');
  await migrate(driver);
  const store = new AppStore({ openDriver: async () => driver, catalog, config: GAME_CONFIG, newId: idFactory('eco') });
  await store.init();
  await store.completeOnboarding('Tester', true);
  return store;
}

async function show(path: string) {
  const store = await readyStore();
  const Screen = require(path).default;
  await render(
    <SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 47, left: 0, right: 0, bottom: 34 } }}>
      <AppProvider store={store}>
        <Screen />
      </AppProvider>
    </SafeAreaProvider>,
  );
}

beforeEach(async () => {
  jest.clearAllMocks();
  mockRequests.length = 0;
  mockParams = {};
  server();
  await act(() => economy.refreshConfig());
});

describe('crates', () => {
  it('publishes odds and pity before the player can open', async () => {
    await show('@/app/economy/crates');
    expect(await screen.findByText('Street crate')).toBeTruthy();
    expect(screen.getByLabelText(/Odds: Common 70%, Rare 30%/)).toBeTruthy();
    expect(screen.getByText(/Pity: at least Rare within 10 openings · 6 to go/)).toBeTruthy();
    expect(screen.getByText(/never money/)).toBeTruthy();
    await fireEvent.press(screen.getByLabelText('Open'));
    expect(mockRouter.push).toHaveBeenCalledWith({ pathname: '/economy/open', params: { crate: 'street' } });
  });

  it('reopens an interrupted reveal instead of losing it', async () => {
    server({ 'GET /v1/crates/openings/unseen': () => ({ status: 200, body: [{ openingId: 'open_unseen12345', crateId: 'street', rarity: 'rare', pityApplied: 0, createdAt: 1, vehicleId: CAR.id, collectibleId: 'vc_x' }] }) });
    await show('@/app/economy/crates');
    await waitFor(() => expect(mockRouter.push).toHaveBeenCalledWith({ pathname: '/economy/open', params: { recover: 'open_unseen12345' } }));
  });

  it('opens with one idempotency key, reuses it on retry and acknowledges the reveal', async () => {
    let fail = true;
    server({ 'POST /v1/crates/street/open': () => (fail ? { status: 503, body: { error: 'unavailable' } } : { status: 200, body: OPENING }) });
    mockParams = { crate: 'street' };
    await show('@/app/economy/open');
    expect(await screen.findByText('The crate did not open')).toBeTruthy();
    expect(screen.getByText(/You will not be charged twice/)).toBeTruthy();
    fail = false;
    await fireEvent.press(screen.getByLabelText('Try again'));
    expect(await screen.findByText(catalog.displayName(CAR))).toBeTruthy();
    const opens = mockRequests.filter((r) => r.path === '/v1/crates/street/open');
    expect(opens).toHaveLength(2);
    expect(opens[0]!.headers['Idempotency-Key']).toBe(opens[1]!.headers['Idempotency-Key']);
    await waitFor(() => expect(mockRequests.some((r) => r.path === '/v1/crates/openings/open_abcdefgh1234/seen')).toBe(true));
  });
});

describe('market', () => {
  it('buys at the price the player saw', async () => {
    await show('@/app/economy/market');
    expect(await screen.findByText('Private collector')).toBeTruthy();
    await fireEvent.press(screen.getByLabelText('Buy'));
    expect(screen.getByText(/balance after: 200 VC/)).toBeTruthy();
    await fireEvent.press(screen.getByLabelText('Confirm purchase'));
    await waitFor(() => expect(screen.getByText(/Bought/)).toBeTruthy());
    const buy = mockRequests.find((r) => r.path.endsWith('/buy'))!;
    expect(buy.body).toEqual({ expectedPrice: 300 });
    expect(buy.headers['Idempotency-Key']).toMatch(/^[0-9a-f]{32}$/);
  });
});

describe('feature flags', () => {
  it('shows a plain "not available" state when the server turns a feature off', async () => {
    server({ 'GET /v1/config': () => ({ status: 200, body: { ...CONFIG, features: ['economy'] } }) });
    await act(() => economy.refreshConfig());
    await show('@/app/economy/market');
    expect(await screen.findByText('Not available yet')).toBeTruthy();
    expect(mockRequests.some((r) => r.path.startsWith('/v1/market'))).toBe(false);
  });

  it('never offers a VYNR Black purchase while billing is unavailable', async () => {
    server({ 'GET /v1/entitlements': () => ({ status: 200, body: { black: false, subscriptions: [] } }) });
    await show('@/app/economy/black');
    expect(await screen.findByText('Not available yet')).toBeTruthy();
    expect(screen.queryByText(/Subscribe/)).toBeNull();
    expect(screen.getByText(/never includes VYNR Credits/)).toBeTruthy();
  });
});

describe('wallet', () => {
  it('shows the server balance and ledger', async () => {
    server({ 'GET /v1/wallet/ledger': () => ({ status: 200, body: [{ id: 2, delta: -240, balanceAfter: 500, reason: 'crate', ref: 'street', createdAt: 1 }, { id: 1, delta: 740, balanceAfter: 740, reason: 'discovery', ref: 'd', createdAt: 1 }] }) });
    await show('@/app/economy/wallet');
    expect(await screen.findByText('Crate opened')).toBeTruthy();
    expect(screen.getByLabelText('+740 VYNR Credits')).toBeTruthy();
    expect(screen.getByLabelText('-240 VYNR Credits')).toBeTruthy();
  });
});

describe('verified discovery', () => {
  it('registers the discovery with the server, citing the recognitionId, and shows the verified reward', async () => {
    const v = catalog.vehicles.find((x) => x.id === 'toyota-corolla-e210')!;
    const maker = catalog.getManufacturer(v.manufacturerId)!.name;
    server({
      'POST /v1/discoveries': () => ({
        status: 200,
        body: { discoveryId: 'disc_1', vehicleId: v.id, first: true, rewardVc: 25, xp: 25, balance: 25, collectible: { ...OPENING.collectible, vehicleId: v.id, serial: 12 }, number: 1 },
      }),
    });
    const { startScanSession, getOutcome } = require('@/state/scanSession') as typeof import('@/state/scanSession');
    startScanSession({
      id: 'scan-v',
      image: null,
      previewUri: null,
      redaction: null,
      createdAt: Date.now(),
      result: {
        vehicleDetected: true,
        candidates: [{ make: maker, model: v.model, generation: v.generation, confidence: 0.92 }],
        notes: null,
        provider: 'remote',
        simulated: false,
        recognitionId: 'rec_abcdefgh12345678',
      },
    });
    mockParams = { scanId: 'scan-v' };
    await show('@/app/identify');
    await fireEvent.press(await screen.findByLabelText('Register discovery'));
    await waitFor(() => expect(mockRequests.some((r) => r.path === '/v1/discoveries')).toBe(true));
    const claim = mockRequests.find((r) => r.path === '/v1/discoveries')!;
    expect(claim.body).toEqual({ recognitionId: 'rec_abcdefgh12345678', vehicleId: v.id });
    expect(claim.headers.Authorization).toBe(`Bearer ${'T'.repeat(43)}`);

    const [arg] = mockRouter.replace.mock.calls[0];
    expect(getOutcome(arg.params.encounterId)).toBeTruthy();
    mockParams = { encounterId: arg.params.encounterId };
    await show('@/app/discovery/[encounterId]');
    expect(await screen.findByText('CONFIRMED DISCOVERY #1')).toBeTruthy();
    expect(screen.getByText('+25 VC')).toBeTruthy();
    expect(screen.getByText(/Collectible #12/)).toBeTruthy();
  });
});

describe('Prompt 5: remaining economy screens', () => {
  const SEASON = {
    id: 'midnight-japan',
    name: 'Midnight Japan',
    theme: {},
    startsAt: 0,
    endsAt: Date.now() + 30 * 86_400_000,
    tiers: [
      { tier: 1, xp: 100, free: { vc: 100 }, premium: { cosmetic: 'frame-sakura' } },
      { tier: 2, xp: 500, free: { vc: 200 } },
    ],
  };

  async function withConfig(patch: Record<string, unknown>) {
    server({ 'GET /v1/config': () => ({ status: 200, body: { ...CONFIG, ...patch } }) });
    await act(() => economy.refreshConfig());
  }

  it('shows only the private alpha entries in the hub when the server enables just the core economy', async () => {
    await withConfig({ features: ['economy'] });
    await show('@/app/economy/index');
    expect(await screen.findByText('Garage albums')).toBeTruthy();
    expect(screen.getByText('Achievements')).toBeTruthy();
    expect(screen.getByText('Collector account')).toBeTruthy();
    for (const hidden of ['Crates', 'Showroom', 'Market', 'Customise', 'VYNR Black', 'Collector profile']) expect(screen.queryByText(hidden)).toBeNull();
    expect(mockRequests.some((r) => /crates|market|seasons|profile/.test(r.path))).toBe(false);
  });

  it('buys from the showroom at the published price with one idempotency key', async () => {
    const car = catalog.vehicles[0]!;
    server({ [`POST /v1/showroom/${car.id}`]: () => ({ status: 200, body: { collectible: { ...OPENING.collectible, vehicleId: car.id, serial: 41 }, balance: 320 } }) });
    await show('@/app/economy/showroom');
    await fireEvent.press(await screen.findByText(catalog.displayName(car)));
    const price = CONFIG.showroomVc[car.rarity];
    await fireEvent.press(screen.getByText(`Buy for ${price.toLocaleString()} VC`));
    expect(await screen.findByText(/Added #41 to your garage/)).toBeTruthy();
    const buy = mockRequests.find((r) => r.path === `/v1/showroom/${car.id}`)!;
    expect(buy.headers['Idempotency-Key']).toMatch(/^[A-Za-z0-9_-]{8,64}$/);
  });

  it('shows season tiers, claims a reached free tier, and keeps the Black track cosmetic', async () => {
    await withConfig({ seasons: [SEASON], cosmetics: [{ id: 'frame-sakura', kind: 'frame', name: 'Sakura frame', priceVc: null, black: true, season: SEASON.id }] });
    server({
      'GET /v1/config': () => ({ status: 200, body: { ...CONFIG, seasons: [SEASON] } }),
      [`GET /v1/seasons/${SEASON.id}`]: () => ({ status: 200, body: { season: SEASON, xp: 150, claims: [] } }),
      'GET /v1/achievements': () => ({ status: 200, body: [{ id: 'first-spot', name: 'First spot', description: 'Register a discovery', rewardVc: 50, track: 'discovery', claimed: false, complete: true }] }),
      [`POST /v1/seasons/${SEASON.id}/tiers/1/claim`]: () => ({ status: 200, body: { balance: 600 } }),
    });
    await show('@/app/economy/season');
    expect(await screen.findByText('Tier 1')).toBeTruthy();
    expect(screen.getByText('BLACK')).toBeTruthy();
    const claims = screen.getAllByText('Claim');
    await fireEvent.press(claims[0]!);
    expect(await screen.findByText('Reward claimed.')).toBeTruthy();
    expect(mockRequests.some((r) => r.method === 'POST' && r.path === `/v1/seasons/${SEASON.id}/tiers/1/claim`)).toBe(true);
    expect(screen.getByText('First spot')).toBeTruthy();
  });

  it('shows achievements without a season when seasons are off', async () => {
    await withConfig({ features: ['economy'] });
    server({
      'GET /v1/config': () => ({ status: 200, body: { ...CONFIG, features: ['economy'] } }),
      'GET /v1/achievements': () => ({ status: 200, body: [{ id: 'first-spot', name: 'First spot', description: 'Register a discovery', rewardVc: 50, track: 'discovery', claimed: false, complete: true }] }),
      'POST /v1/achievements/first-spot/claim': () => ({ status: 200, body: { rewardVc: 50, balance: 550 } }),
    });
    await show('@/app/economy/season');
    await fireEvent.press(await screen.findByText('Claim'));
    expect(await screen.findByText('+50 VC')).toBeTruthy();
    expect(mockRequests.some((r) => r.path.startsWith('/v1/seasons'))).toBe(false);
  });

  it('keeps customisation off unless the social group is on, and equips through the profile when it is', async () => {
    await withConfig({ features: ['economy'] });
    await show('@/app/economy/customise');
    expect(await screen.findByText(/not available yet/i)).toBeTruthy();
    expect(mockRequests.some((r) => r.path === '/v1/profile')).toBe(false);
  });

  it('equips an owned cosmetic through the profile when the social group is on', async () => {
    const frame = { id: 'frame-neon', kind: 'frame', name: 'Neon frame', priceVc: 200, black: false, season: null };
    const patched = { ...CONFIG, cosmetics: [frame] };
    server({
      'GET /v1/config': () => ({ status: 200, body: patched }),
      'GET /v1/me': () => ({ status: 200, body: { ...ME, cosmetics: ['frame-neon'] } }),
      'PUT /v1/profile': () => ({ status: 200, body: { handle: null, public: false, frame: 'frame-neon' } }),
    });
    await act(() => economy.refreshConfig());
    await show('@/app/economy/customise');
    await fireEvent.press(await screen.findByText('Equip'));
    await waitFor(() => expect(mockRequests.some((r) => r.method === 'PUT' && r.path === '/v1/profile')).toBe(true));
    expect(mockRequests.find((r) => r.method === 'PUT')!.body).toEqual({ frame: 'frame-neon' });
  });

  it('lets a private alpha player export and delete the collector account without social features', async () => {
    await withConfig({ features: ['economy'] });
    server({
      'GET /v1/config': () => ({ status: 200, body: { ...CONFIG, features: ['economy'] } }),
      'GET /v1/account/export': () => ({ status: 200, body: { account: { handle: null, public_profile: 0 }, discoveries: [] } }),
      'DELETE /v1/account': () => ({ status: 200, body: { deleted: true } }),
    });
    await show('@/app/economy/profile');
    expect(await screen.findByText('Export server data')).toBeTruthy();
    expect(screen.queryByLabelText('Collector handle')).toBeNull();
    await fireEvent.press(screen.getByText('Delete collector account…'));
    expect(mockRequests.some((r) => r.method === 'DELETE')).toBe(false);
    await fireEvent.press(screen.getByText('Delete collector account for good'));
    expect(await screen.findByText(/Collector account deleted/)).toBeTruthy();
    expect(mockRequests.filter((r) => r.method === 'DELETE' && r.path === '/v1/account')).toHaveLength(1);
    expect(economy.account.getToken()).toBeNull();
  });
});
