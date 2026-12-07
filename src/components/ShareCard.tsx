import { Image } from 'expo-image';
import type { ComponentRef, Ref } from 'react';
import { StyleSheet, View } from 'react-native';

import { RARITY_LABELS } from '@/catalog';
import { ApertureMark, GradientRing } from '@/components/Brand';
import { Txt } from '@/components/ui';
import { CARD_SIZES, type CardFormat, type ShareCardModel } from '@/share/card';
import { colors, rarityColors, radius, space } from '@/theme/tokens';

/** On-screen size; the export scales this to CARD_SIZES. */
export const CARD_PREVIEW_WIDTH = 300;

/**
 * The shareable discovery card. Original VYNR artwork only: the aperture mark,
 * Inter Tight, the violet canvas and the rarity colour. Shows only the fields
 * in `ShareCardModel`, which is built from an allowlist.
 */
export function ShareCard({ card, format, ref }: { card: ShareCardModel; format: CardFormat; ref?: Ref<ComponentRef<typeof View>> }) {
  const size = CARD_SIZES[format];
  const height = (CARD_PREVIEW_WIDTH * size.height) / size.width;
  const tone = rarityColors[card.rarity];
  const portrait = format === 'portrait';
  return (
    <View
      ref={ref}
      collapsable={false}
      style={[styles.card, { width: CARD_PREVIEW_WIDTH, height, borderColor: tone.line }]}
      accessible
      accessibilityLabel={`Share card: ${card.make} ${card.model}, ${card.generation}, ${RARITY_LABELS[card.rarity]}, discovery number ${card.discoveryNumber}, ${card.xp} XP`}
    >
      <View style={[StyleSheet.absoluteFill, { backgroundColor: tone.soft }]} />
      <View style={styles.top}>
        <View style={styles.brand}>
          <ApertureMark size={16} />
          <Txt variant="label" color={colors.text}>
            VYNR
          </Txt>
        </View>
        <Txt variant="label" color={tone.fg}>
          {card.firstDiscovery ? 'NEW DISCOVERY' : 'SPOTTED'}
        </Txt>
      </View>

      {card.photoUri ? (
        <View style={[styles.photo, { height: portrait ? 210 : 112 }]}>
          <Image source={{ uri: card.photoUri }} style={StyleSheet.absoluteFill} contentFit="cover" accessibilityIgnoresInvertColors />
          <View style={styles.photoTag}>
            <Txt variant="label" color={colors.text} style={{ fontSize: 8 }}>
              FACES AND PLATES BLURRED
            </Txt>
          </View>
        </View>
      ) : (
        <View style={[styles.mark, { height: portrait ? 210 : 96 }]}>
          <GradientRing size={portrait ? 150 : 84} stroke={3} />
          <Txt variant="display" color={tone.fg} style={styles.markText}>
            #{card.discoveryNumber}
          </Txt>
        </View>
      )}

      <View style={{ gap: 2 }}>
        <Txt variant="small" color={colors.textMuted}>
          {card.make}
        </Txt>
        <Txt variant={portrait ? 'display' : 'h1'} numberOfLines={2}>
          {card.model}
        </Txt>
        <Txt variant="small" color={colors.textMuted}>
          {card.generation} · {card.years}
        </Txt>
      </View>

      <View style={styles.row}>
        <Stat label="RARITY" value={RARITY_LABELS[card.rarity]} color={tone.fg} />
        <Stat label="DISCOVERY" value={`#${card.discoveryNumber}`} />
        <Stat label="XP" value={`+${card.xp}`} color={colors.accent} />
        {card.vc != null && card.vc > 0 ? <Stat label="VC" value={`+${card.vc}`} color={colors.blue} /> : null}
      </View>

      <View style={{ flex: 1 }} />
      <View style={styles.footer}>
        <Txt variant="small" color={colors.text}>
          {card.collector}
        </Txt>
        <Txt variant="label" color={colors.textFaint} style={{ fontSize: 9 }}>
          {card.simulated ? 'SIMULATED · DEV BUILD' : card.verified ? `CONFIRMED · ${card.spotted.toUpperCase()}` : card.spotted.toUpperCase()}
        </Txt>
      </View>
    </View>
  );
}

function Stat({ label, value, color }: { label: string; value: string; color?: string }) {
  return (
    <View style={styles.stat}>
      <Txt variant="label" color={colors.textFaint} style={{ fontSize: 9 }}>
        {label}
      </Txt>
      <Txt variant="h3" color={color ?? colors.text}>
        {value}
      </Txt>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: colors.bg,
    borderRadius: radius.lg,
    borderWidth: 1,
    padding: space.lg,
    gap: space.md,
    overflow: 'hidden',
  },
  top: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  brand: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  photo: { borderRadius: radius.md, overflow: 'hidden', backgroundColor: colors.surface },
  photoTag: {
    position: 'absolute',
    left: 8,
    bottom: 8,
    paddingHorizontal: 6,
    paddingVertical: 3,
    borderRadius: radius.pill,
    backgroundColor: colors.glassStrong,
  },
  mark: { alignItems: 'center', justifyContent: 'center' },
  markText: { position: 'absolute' },
  row: { flexDirection: 'row', gap: space.sm, flexWrap: 'wrap' },
  stat: {
    flexGrow: 1,
    minWidth: 56,
    paddingVertical: space.sm,
    paddingHorizontal: space.sm,
    borderRadius: radius.sm,
    backgroundColor: colors.glass,
    gap: 2,
  },
  footer: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-end' },
});
