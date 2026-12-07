import * as Sharing from 'expo-sharing';
import { router, useLocalSearchParams } from 'expo-router';
import { type ComponentRef, useMemo, useRef, useState } from 'react';
import { Platform, View } from 'react-native';
import { captureRef } from 'react-native-view-shot';

import { catalog } from '@/catalog';
import { ShareCard } from '@/components/ShareCard';
import { BackHeader, Button, Chip, Notice, Screen, Txt } from '@/components/ui';
import { useClaimState } from '@/economy/hooks';
import { buildShareCard, CARD_SIZES, type CardFormat, shareMessage } from '@/share/card';
import { useAppState, useHaptics } from '@/state/AppProvider';
import { colors, space } from '@/theme/tokens';

/**
 * Builds a discovery card and hands the image to the system share sheet
 * (Instagram, TikTok, Stories, messaging). The image is rendered on the phone
 * from the allowlisted card model; nothing is uploaded by VYNR.
 */
export default function ShareDiscovery() {
  const { encounterId } = useLocalSearchParams<{ encounterId: string }>();
  const state = useAppState();
  const haptics = useHaptics();
  const claim = useClaimState(encounterId);
  const [format, setFormat] = useState<CardFormat>('portrait');
  const [includePhoto, setIncludePhoto] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const cardRef = useRef<ComponentRef<typeof View>>(null);

  const encounter = state.encounters.find((e) => e.id === encounterId);
  const card = useMemo(
    () =>
      encounter
        ? buildShareCard({
            encounter,
            encounters: state.encounters,
            catalog,
            collector: state.player?.username ?? '',
            includePhoto,
            verified: claim?.kind === 'verified' ? { vc: claim.claim.rewardVc, number: claim.claim.number } : null,
          })
        : null,
    [encounter, state.encounters, state.player?.username, includePhoto, claim],
  );

  const share = async () => {
    if (!card || busy) return;
    setBusy(true);
    setError(null);
    try {
      if (Platform.OS === 'web' || !(await Sharing.isAvailableAsync())) throw new Error('Sharing is not available on this device.');
      const size = CARD_SIZES[format];
      const uri = await captureRef(cardRef, { format: 'png', quality: 1, width: size.width, height: size.height, result: 'tmpfile' });
      await Sharing.shareAsync(uri, { mimeType: 'image/png', UTI: 'public.png', dialogTitle: shareMessage(card) });
      haptics.success();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not create the image.');
    } finally {
      setBusy(false);
    }
  };

  const header = <BackHeader title="Share discovery" onBack={() => router.back()} />;
  if (!card) {
    return (
      <Screen header={header}>
        <Notice tone="info" title="Nothing to share" body="Only catalog discoveries can be shared." />
      </Screen>
    );
  }

  return (
    <Screen header={header} contentStyle={{ alignItems: 'center', gap: space.lg, paddingBottom: space.xxxl }}>
      <View style={{ flexDirection: 'row', gap: space.sm }} accessibilityRole="radiogroup">
        <Chip label="Story 9:16" selected={format === 'portrait'} onPress={() => setFormat('portrait')} />
        <Chip label="Square 1:1" selected={format === 'square'} onPress={() => setFormat('square')} />
        {encounter?.photoUri ? <Chip label="Include photo" selected={includePhoto} onPress={() => setIncludePhoto((v) => !v)} /> : null}
      </View>
      <ShareCard ref={cardRef} card={card} format={format} />
      {error && <Notice tone="danger" title="Could not share" body={error} />}
      <Button label="Share" icon="share" loading={busy} onPress={() => void share()} style={{ alignSelf: 'stretch' }} />
      <Txt variant="small" color={colors.textMuted} align="center">
        Cards never include where or exactly when you spotted the car, plates, faces or your account details. Photos are
        only the blurred copy saved on this phone.
      </Txt>
    </Screen>
  );
}
