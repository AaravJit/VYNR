import { router, useFocusEffect, useIsFocused } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { View } from 'react-native';

import { catalog, RARITY_LABELS } from '@/catalog';
import { EconomyScreen, percent, RemoteView, Vc } from '@/components/economy';
import { Button, Notice, Panel, ProgressBar, Txt } from '@/components/ui';
import { useEconomyConfig, useFeature, useRemote } from '@/economy/hooks';
import { economy } from '@/economy/runtime';
import type { CrateInfo, PityStatus } from '@/economy/types';
import { colors, rarityColors, space } from '@/theme/tokens';

/**
 * Crates with their full published odds and pity rule, shown before the
 * player can open one. Crates cost earned VYNR Credits only; there is no way
 * to buy credits or crates with money.
 */
export default function Crates() {
  const cfg = useEconomyConfig();
  const crates = cfg.kind === 'ready' ? cfg.config.crates : [];
  const [state, retry] = useRemote(
    () =>
      economy.authed(async (api) => {
        const [me, unseen, pity] = await Promise.all([api.me(), api.unseenOpenings(), Promise.all(crates.map((c) => api.pity(c.id)))]);
        return { balance: me.balance, unseen, pity: Object.fromEntries(crates.map((c, i) => [c.id, pity[i] ?? null])) as Record<string, PityStatus | null> };
      }),
    [crates.length],
    useFeature('crates'),
  );
  const focused = useIsFocused();
  const recovered = useRef(new Set<string>());
  // Fresh balance and pity every time the player comes back from an opening.
  const [mounted, setMounted] = useState(false);
  useFocusEffect(
    useCallback(() => {
      if (mounted) retry();
      setMounted(true);
    }, [mounted, retry]),
  );
  // An opening interrupted before its reveal (app closed, connection lost) is shown again, once.
  useEffect(() => {
    if (!focused || state.status !== 'ready') return;
    const next = state.data.unseen.find((u) => !recovered.current.has(u.openingId));
    if (next) {
      recovered.current.add(next.openingId);
      router.push({ pathname: '/economy/open', params: { recover: next.openingId } });
    }
  }, [state, focused]);

  return (
    <EconomyScreen title="Crates" feature="crates">
      <Notice
        tone="info"
        title="How crates work"
        body="Crates cost VYNR Credits you earn by playing, never money. Every crate lists its exact odds and its pity guarantee. The showroom sells any car at a fixed price if you would rather not leave it to chance."
      />
      <RemoteView state={state} retry={retry}>
        {({ balance, pity }) => (
          <>
            <Txt variant="small" color={colors.textMuted} accessibilityLiveRegion="polite">
              Balance: {balance.toLocaleString()} VC
            </Txt>
            {crates.map((c) => (
              <CrateCard key={c.id} crate={c} pity={pity[c.id] ?? null} canAfford={balance >= c.priceVc} />
            ))}
          </>
        )}
      </RemoteView>
    </EconomyScreen>
  );
}

function CrateCard({ crate, pity, canAfford }: { crate: CrateInfo; pity: PityStatus | null; canAfford: boolean }) {
  const [showAll, setShowAll] = useState(false);
  const odds = crate.odds;
  return (
    <Panel style={{ gap: space.sm }}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
        <Txt variant="h3">{crate.name}</Txt>
        <Vc amount={crate.priceVc} />
      </View>
      <Txt variant="small" color={colors.textMuted}>
        {crate.description}
      </Txt>
      <View accessible accessibilityLabel={`Odds: ${odds.rarities.map((r) => `${RARITY_LABELS[r.rarity]} ${percent(r.probability)}`).join(', ')}`} style={{ gap: 4 }}>
        {odds.rarities.map((r) => (
          <View key={r.rarity} style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
            <Txt variant="small" color={rarityColors[r.rarity].fg} style={{ width: 84 }}>
              {RARITY_LABELS[r.rarity]}
            </Txt>
            <View style={{ flex: 1 }}>
              <ProgressBar value={r.probability} color={rarityColors[r.rarity].fg} height={4} />
            </View>
            <Txt variant="mono" style={{ width: 52, textAlign: 'right' }}>
              {percent(r.probability)}
            </Txt>
          </View>
        ))}
      </View>
      {odds.pity && (
        <Txt variant="small" color={colors.textMuted}>
          Pity: at least {RARITY_LABELS[odds.pity.minRarity]} within {odds.pity.after} openings
          {pity ? ` · ${Math.max(0, odds.pity.after - pity.openedSince)} to go` : ''}.
        </Txt>
      )}
      <Button label={showAll ? 'Hide per-car odds' : `Per-car odds (${odds.items.length} cars)`} variant="ghost" compact onPress={() => setShowAll((s) => !s)} />
      {showAll && <PerCarOdds crate={crate} />}
      {crate.availableUntil && (
        <Txt variant="small" color={colors.textFaint}>
          Available until {new Date(crate.availableUntil).toLocaleDateString()}
        </Txt>
      )}
      <Button
        label={canAfford ? 'Open' : 'Not enough VC'}
        icon="crate"
        disabled={!canAfford}
        onPress={() => router.push({ pathname: '/economy/open', params: { crate: crate.id } })}
      />
    </Panel>
  );
}

function PerCarOdds({ crate }: { crate: CrateInfo }) {
  return (
    <View style={{ gap: 2 }}>
      {crate.odds.items.map((i) => {
        const v = catalog.getVehicle(i.vehicleId);
        return (
          <View key={i.vehicleId} style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
            <Txt variant="small" color={colors.textMuted} numberOfLines={1} style={{ flex: 1 }}>
              {v ? `${catalog.displayName(v)} ${v.generation}` : i.vehicleId}
            </Txt>
            <Txt variant="mono" color={colors.textMuted}>
              {percent(i.probability)}
            </Txt>
          </View>
        );
      })}
    </View>
  );
}
