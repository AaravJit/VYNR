import { router } from 'expo-router';
import type { ReactNode } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';

import { catalog } from '@/catalog';
import { VehicleEmblem } from '@/components/game';
import { Icon, type IconName } from '@/components/Icon';
import { BackHeader, Button, Notice, Panel, RarityBadge, Screen, Txt } from '@/components/ui';
import { type Remote, useEconomyConfig, useFeature } from '@/economy/hooks';
import type { ClientFeature } from '@/economy/flags';
import type { Collectible } from '@/economy/types';
import { colors, space } from '@/theme/tokens';

/** VYNR Credits, always labelled so nobody mistakes them for money. */
export function Vc({ amount, signed, variant = 'mono', color }: { amount: number; signed?: boolean; variant?: 'mono' | 'h2' | 'stat' | 'h3'; color?: string }) {
  const sign = signed && amount > 0 ? '+' : '';
  return (
    <Txt variant={variant} color={color ?? (signed ? (amount >= 0 ? colors.blue : colors.textMuted) : colors.text)} accessibilityLabel={`${sign}${amount} VYNR Credits`}>
      {sign}
      {amount.toLocaleString()} VC
    </Txt>
  );
}

/**
 * Frame for every economy screen: a back header, and a plain explanation when
 * the feature is off in this build or on the server, so nothing half-working
 * is ever shown.
 */
export function EconomyScreen({ title, feature, children, right }: { title: string; feature: ClientFeature; children: ReactNode; right?: ReactNode }) {
  const enabled = useFeature(feature);
  const cfg = useEconomyConfig();
  return (
    <Screen edges={['top', 'bottom']} header={<BackHeader title={title} onBack={() => router.back()} right={right} />} contentStyle={{ paddingBottom: space.xxxl }}>
      {cfg.kind === 'loading' ? (
        <Loading />
      ) : !enabled ? (
        <Notice
          tone="info"
          title="Not available yet"
          body={
            cfg.kind === 'off'
              ? 'This build is not connected to a VYNR server, so collection and trading features are off. Scanning and your local garage still work.'
              : cfg.kind === 'error'
                ? 'VYNR could not be reached. Check your connection and try again.'
                : 'This feature is switched off for now.'
          }
        />
      ) : (
        children
      )}
    </Screen>
  );
}

export function Loading({ label = 'Loading…' }: { label?: string }) {
  return (
    <View style={styles.loading} accessible accessibilityLabel={label}>
      <ActivityIndicator color={colors.accent} />
    </View>
  );
}

/** Renders a remote value with consistent loading and retryable error states. */
export function RemoteView<T>({ state, retry, children }: { state: Remote<T>; retry: () => void; children: (data: T) => ReactNode }) {
  if (state.status === 'loading') return <Loading />;
  if (state.status === 'error')
    return (
      <>
        <Notice tone="danger" title="Could not load" body={state.message} />
        <Button label="Try again" icon="refresh" variant="secondary" onPress={retry} />
      </>
    );
  return <>{children(state.data)}</>;
}

export function HubLink({ icon, title, body, href, right }: { icon: IconName; title: string; body: string; href: string; right?: ReactNode }) {
  return (
    <Panel onPress={() => router.push(href as never)} accessibilityLabel={`${title}. ${body}`} style={styles.hub}>
      <View style={styles.hubIcon}>
        <Icon name={icon} size={20} color={colors.accent} />
      </View>
      <View style={{ flex: 1, gap: 2 }}>
        <Txt variant="h3">{title}</Txt>
        <Txt variant="small" color={colors.textMuted}>
          {body}
        </Txt>
      </View>
      {right ?? <Icon name="chevron-right" size={18} color={colors.textFaint} />}
    </Panel>
  );
}

export const ORIGIN_LABEL: Record<Collectible['origin'], string> = { discovered: 'Discovered', unboxed: 'From a crate', showroom: 'Showroom' };

export function CollectibleRow({ item, onPress, right }: { item: Pick<Collectible, 'vehicleId' | 'serial' | 'colour' | 'origin'>; onPress?: () => void; right?: ReactNode }) {
  const v = catalog.getVehicle(item.vehicleId);
  if (!v) return null;
  return (
    <Panel onPress={onPress} style={styles.row} accessibilityLabel={`${catalog.displayName(v)} number ${item.serial}, ${v.rarity}`}>
      <VehicleEmblem vehicle={v} size={44} />
      <View style={{ flex: 1, gap: 3 }}>
        <Txt variant="h3" numberOfLines={1}>
          {catalog.displayName(v)}
        </Txt>
        <Txt variant="small" color={colors.textMuted} numberOfLines={1}>
          #{item.serial} · {v.generation} · {item.colour} · {ORIGIN_LABEL[item.origin]}
        </Txt>
        <RarityBadge rarity={v.rarity} size="sm" />
      </View>
      {right ?? (onPress ? <Icon name="chevron-right" size={18} color={colors.textFaint} /> : null)}
    </Panel>
  );
}

export function percent(p: number): string {
  if (p === 0) return '0%';
  if (p < 0.001) return '<0.1%';
  return `${(p * 100).toFixed(p < 0.1 ? 1 : 0)}%`;
}

const styles = StyleSheet.create({
  loading: { paddingVertical: space.xxl, alignItems: 'center' },
  hub: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  hubIcon: { width: 40, height: 40, borderRadius: 20, backgroundColor: colors.accentSoft, alignItems: 'center', justifyContent: 'center' },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.md, padding: space.md },
});
