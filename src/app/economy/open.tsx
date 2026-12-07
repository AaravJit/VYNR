import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { AccessibilityInfo, Animated, Easing, StyleSheet, View } from 'react-native';

import { catalog, RARITY_LABELS } from '@/catalog';
import { GradientRing } from '@/components/Brand';
import { EconomyScreen, Loading, Vc } from '@/components/economy';
import { VehicleEmblem } from '@/components/game';
import { Button, Notice, Panel, RarityBadge, Txt } from '@/components/ui';
import { revealFeedback } from '@/domain/feedback';
import type { Rarity } from '@/domain/types';
import { EconomyApiError, economyMessage } from '@/economy/api';
import { newIdempotencyKey } from '@/economy/hooks';
import { economy } from '@/economy/runtime';
import { playSound } from '@/services/sound';
import { useAppState, useHaptics } from '@/state/AppProvider';
import { colors, rarityColors, space } from '@/theme/tokens';

interface Revealed {
  openingId: string;
  vehicleId: string;
  serial: number | null;
  rarity: Rarity;
  pityApplied: boolean;
  duplicate: boolean;
  balance: number | null;
}

/**
 * Opens a crate, or recovers an opening whose reveal was interrupted. The
 * server draws, charges and mints in one transaction; the app only reveals.
 * The idempotency key is fixed for this screen, so "Try again" after a dropped
 * connection returns the same result instead of charging twice. The reveal is
 * short, skippable, announced to screen readers, and static with reduce motion.
 */
export default function OpenCrate() {
  const { crate, recover } = useLocalSearchParams<{ crate?: string; recover?: string }>();
  const state = useAppState();
  const haptics = useHaptics();
  const [key] = useState(newIdempotencyKey);
  const [result, setResult] = useState<Revealed | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [revealed, setRevealed] = useState(false);
  const [anim] = useState(() => new Animated.Value(0));

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        let r: Revealed;
        if (recover) {
          const unseen = await economy.authed((api) => api.unseenOpenings());
          const o = unseen.find((u) => u.openingId === recover) ?? unseen[0];
          if (!o) return void (cancelled || router.back());
          r = { openingId: o.openingId, vehicleId: o.vehicleId, serial: null, rarity: o.rarity, pityApplied: !!o.pityApplied, duplicate: false, balance: null };
        } else {
          const o = await economy.authed((api) => api.openCrate(crate!, key));
          r = { openingId: o.openingId, vehicleId: o.collectible.vehicleId, serial: o.collectible.serial, rarity: o.rarity, pityApplied: o.pityApplied, duplicate: o.duplicate, balance: o.balance };
        }
        if (!cancelled) setResult(r);
      } catch (e) {
        if (!cancelled) setError(economyMessage(e) + (e instanceof EconomyApiError && e.retryable ? ' You will not be charged twice.' : ''));
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [attempt]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!result) return;
    // Acknowledge first, so returning to the crates screen never offers this reveal again.
    void economy.authed((api) => api.markSeen(result.openingId)).catch(() => undefined);
    const fb = revealFeedback(result.rarity, true);
    haptics.success();
    playSound(fb.sound, state.settings.soundEnabled);
    let cancelled = false;
    void AccessibilityInfo.isReduceMotionEnabled().then((reduce) => {
      if (cancelled) return;
      if (reduce) {
        anim.setValue(1);
        setRevealed(true);
        return;
      }
      Animated.timing(anim, { toValue: 1, duration: fb.revealMs + 300, easing: Easing.out(Easing.back(1.3)), useNativeDriver: true }).start(() => setRevealed(true));
    });
    return () => {
      cancelled = true;
    };
  }, [result]); // eslint-disable-line react-hooks/exhaustive-deps

  const skip = () => {
    anim.stopAnimation();
    anim.setValue(1);
    setRevealed(true);
  };

  const v = result ? catalog.getVehicle(result.vehicleId) : undefined;
  const tone = result ? rarityColors[result.rarity] : null;
  return (
    <EconomyScreen title={recover ? 'Your last crate' : 'Opening'} feature="crates">
      {error ? (
        <>
          <Notice tone="danger" title="The crate did not open" body={error} />
          <Button
            label="Try again"
            icon="refresh"
            onPress={() => {
              setError(null);
              setAttempt((a) => a + 1);
            }}
          />
          <Button label="Back" variant="secondary" onPress={() => router.back()} />
        </>
      ) : !result || !v || !tone ? (
        <Loading label="Opening crate" />
      ) : (
        <>
          <Animated.View
            style={[styles.card, { borderColor: tone.line, opacity: anim, transform: [{ scale: anim.interpolate({ inputRange: [0, 1], outputRange: [0.9, 1] }) }] }]}
            accessible
            accessibilityLiveRegion="assertive"
            accessibilityLabel={`${RARITY_LABELS[result.rarity]}: ${catalog.displayName(v)} ${v.generation}${result.serial ? `, number ${result.serial}` : ''}`}
          >
            <View style={[StyleSheet.absoluteFill, { backgroundColor: tone.soft }]} />
            <Txt variant="label" color={tone.fg}>
              {RARITY_LABELS[result.rarity].toUpperCase()}
              {result.pityApplied ? ' · PITY GUARANTEE' : ''}
            </Txt>
            <View style={styles.emblem}>
              <GradientRing size={128} stroke={3} />
              <View style={StyleSheet.absoluteFill as object}>
                <View style={styles.center}>
                  <VehicleEmblem vehicle={v} size={88} />
                </View>
              </View>
            </View>
            <Txt variant="h1" align="center">
              {catalog.displayName(v)}
            </Txt>
            <Txt variant="small" color={colors.textMuted}>
              {v.generation}
              {result.serial ? ` · #${result.serial}` : ''}
            </Txt>
            <RarityBadge rarity={result.rarity} />
            {result.duplicate && (
              <Txt variant="small" color={colors.textMuted} align="center">
                You already owned one. Keep it, list it, or scrap it for credits.
              </Txt>
            )}
          </Animated.View>
          {!revealed ? (
            <Button label="Skip" variant="ghost" onPress={skip} />
          ) : (
            <>
              {result.balance !== null && (
                <Panel style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                  <Txt variant="small" color={colors.textMuted}>
                    Balance
                  </Txt>
                  <Vc amount={result.balance} />
                </Panel>
              )}
              <Button label="Done" icon="check" onPress={() => router.back()} />
              <Button label="View in albums" variant="secondary" onPress={() => router.replace('/economy/albums')} />
            </>
          )}
        </>
      )}
    </EconomyScreen>
  );
}

const styles = StyleSheet.create({
  card: { padding: space.xl, gap: space.md, alignItems: 'center', borderWidth: 1, borderRadius: 20, overflow: 'hidden', backgroundColor: colors.surface },
  emblem: { width: 128, height: 128 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
});
