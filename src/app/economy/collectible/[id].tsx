import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, TextInput, View } from 'react-native';

import { catalog } from '@/catalog';
import { CollectibleRow, EconomyScreen, ORIGIN_LABEL, RemoteView, Vc } from '@/components/economy';
import { Button, Divider, Notice, Panel, SectionHeader, Txt } from '@/components/ui';
import { economyMessage } from '@/economy/api';
import { newIdempotencyKey, useEconomyConfig, useFeature, useRemote } from '@/economy/hooks';
import { economy } from '@/economy/runtime';
import { colors, radius, space } from '@/theme/tokens';

const EVENT: Record<string, string> = {
  discovered: 'Discovered on the street',
  unboxed: 'Opened from a crate',
  showroom: 'Bought from the showroom',
  sale: 'Sold on the market',
  scrapped: 'Scrapped',
  account_deleted: 'Removed when its owner deleted their account',
};

/**
 * One collectible: provenance (owners shown by public handle only), and the
 * owner's actions: list for sale, cancel a listing, or scrap for a refund.
 * Every action is decided and priced by the server.
 */
export default function CollectibleDetail() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const cfg = useEconomyConfig();
  const market = useFeature('marketplace');
  const [data, retry] = useRemote(
    () =>
      economy.authed(async (api) => {
        const [prov, inventory, mine] = await Promise.all([api.provenance(id!), api.inventory(), market ? api.myListings() : Promise.resolve([])]);
        return { prov, owned: inventory.some((c) => c.id === id), listing: mine.find((l) => l.collectibleId === id) ?? null };
      }),
    [id, market],
  );
  const [price, setPrice] = useState('');
  const [busy, setBusy] = useState<null | 'list' | 'cancel' | 'scrap'>(null);
  const [confirmScrap, setConfirmScrap] = useState(false);
  const [message, setMessage] = useState<{ tone: 'info' | 'danger'; text: string } | null>(null);
  // One key per intended action, reused if the player retries after a dropped connection.
  const [listKey] = useState(newIdempotencyKey);
  const [scrapKey] = useState(newIdempotencyKey);

  const run = async (kind: 'list' | 'cancel' | 'scrap', fn: () => Promise<string>) => {
    setBusy(kind);
    setMessage(null);
    try {
      setMessage({ tone: 'info', text: await fn() });
      retry();
    } catch (e) {
      setMessage({ tone: 'danger', text: economyMessage(e) });
    } finally {
      setBusy(null);
    }
  };

  return (
    <EconomyScreen title="Collectible" feature="economy">
      <RemoteView state={data} retry={retry}>
        {({ prov, owned, listing }) => {
          const c = prov.collectible;
          const v = catalog.getVehicle(c.vehicleId);
          const settings = cfg.kind === 'ready' ? cfg.config : null;
          const bounds = v && settings ? settings.market.priceBounds[v.rarity] : null;
          const scrapVc = v && settings ? settings.scrapVc[v.rarity] : null;
          const n = Number(price);
          const valid = !!bounds && Number.isInteger(n) && n >= bounds.min && n <= bounds.max;
          const fee = settings && valid ? Math.ceil(n * settings.market.feeRate) : null;
          return (
            <>
              <CollectibleRow item={c} />
              {c.burned && <Notice tone="info" title="No longer in circulation" body="This collectible was scrapped or removed. Its history is kept." />}

              {owned && market && !listing && bounds && (
                <Panel style={{ gap: space.sm }}>
                  <Txt variant="label">LIST FOR SALE</Txt>
                  <TextInput
                    value={price}
                    onChangeText={(t) => setPrice(t.replace(/[^0-9]/g, ''))}
                    keyboardType="number-pad"
                    placeholder={`${bounds.min}–${bounds.max} VC`}
                    placeholderTextColor={colors.textFaint}
                    accessibilityLabel={`Price in VYNR Credits, between ${bounds.min} and ${bounds.max}`}
                    style={styles.input}
                    maxLength={6}
                  />
                  {fee !== null && (
                    <Txt variant="small" color={colors.textMuted}>
                      You receive {(n - fee).toLocaleString()} VC after the {Math.round((settings?.market.feeRate ?? 0) * 100)}% market fee, which is removed from the game.
                    </Txt>
                  )}
                  <Button
                    label="List"
                    icon="market"
                    disabled={!valid}
                    loading={busy === 'list'}
                    onPress={() => void run('list', async () => (await economy.authed((api) => api.createListing(c.id, n, listKey)), 'Listed on the market.'))}
                  />
                </Panel>
              )}
              {listing && (
                <Panel style={{ gap: space.sm }}>
                  <Txt variant="label" color={colors.accent}>
                    LISTED
                  </Txt>
                  <Vc amount={listing.price} variant="h2" />
                  <Button
                    label="Cancel listing"
                    variant="secondary"
                    loading={busy === 'cancel'}
                    onPress={() => void run('cancel', async () => (await economy.authed((api) => api.cancelListing(listing.id)), 'Listing cancelled.'))}
                  />
                </Panel>
              )}
              {owned && !listing && scrapVc !== null && (
                <Panel style={{ gap: space.sm }}>
                  <Txt variant="small" color={colors.textMuted}>
                    Scrapping removes this collectible for good and refunds {scrapVc} VC. Your discovery record stays.
                  </Txt>
                  {confirmScrap ? (
                    <Button
                      label={`Scrap for ${scrapVc} VC`}
                      variant="danger"
                      loading={busy === 'scrap'}
                      onPress={() =>
                        void run('scrap', async () => {
                          const r = await economy.authed((api) => api.scrap(c.id, scrapKey));
                          setTimeout(() => router.back(), 600);
                          return `Scrapped. +${r.refund} VC.`;
                        })
                      }
                    />
                  ) : (
                    <Button label="Scrap…" variant="ghost" onPress={() => setConfirmScrap(true)} />
                  )}
                </Panel>
              )}
              {message && <Notice tone={message.tone} title={message.text} />}

              <SectionHeader title="Provenance" />
              <Panel style={{ gap: space.sm }}>
                <Txt variant="small" color={colors.textMuted}>
                  Origin: {ORIGIN_LABEL[c.origin]} · {c.edition} edition
                </Txt>
                {prov.history.map((h, i) => (
                  <View key={i} style={{ gap: space.xs }}>
                    <Divider />
                    <Txt variant="bodyStrong">{EVENT[h.kind] ?? h.kind}</Txt>
                    <Txt variant="small" color={colors.textFaint}>
                      {new Date(h.at).toLocaleDateString()}
                      {h.kind !== 'scrapped' ? ` · ${h.toHandle ? `@${h.toHandle}` : 'Private collector'}` : ''}
                      {h.price ? ` · ${h.price.toLocaleString()} VC` : ''}
                    </Txt>
                  </View>
                ))}
              </Panel>
            </>
          );
        }}
      </RemoteView>
    </EconomyScreen>
  );
}

const styles = StyleSheet.create({
  input: {
    backgroundColor: colors.surfaceRaised,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    color: colors.text,
    paddingHorizontal: space.md,
    paddingVertical: space.md,
    fontSize: 17,
  },
});
