import { router } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';

import { catalog, RARITY_LABELS } from '@/catalog';
import { CollectibleRow, EconomyScreen, RemoteView, Vc } from '@/components/economy';
import { VehicleRow } from '@/components/game';
import { Icon } from '@/components/Icon';
import { Button, Chip, EmptyState, Notice, Panel, Txt } from '@/components/ui';
import type { Rarity } from '@/domain/types';
import { economyMessage } from '@/economy/api';
import { newIdempotencyKey, useFeature, useRemote } from '@/economy/hooks';
import { economy } from '@/economy/runtime';
import type { Listing } from '@/economy/types';
import { colors, space } from '@/theme/tokens';

type Tab = 'browse' | 'mine' | 'watch' | 'wish';
const RARITIES: Rarity[] = ['common', 'uncommon', 'rare', 'exotic', 'legendary'];

/**
 * The player market: browse and buy, see your listings, a watchlist of
 * listings and a wishlist of cars. Prices are checked by the server at
 * purchase (`expectedPrice`), so a changed price is never paid silently.
 */
export default function Market() {
  const [tab, setTab] = useState<Tab>('browse');
  const [rarity, setRarity] = useState<Rarity | null>(null);
  const [sort, setSort] = useState<'price_asc' | 'newest'>('price_asc');
  const [data, retry] = useRemote(
    () =>
      economy.authed(async (api) => {
        const [me, listings, mine, watch, wish] = await Promise.all([
          api.me(),
          api.listings({ rarity: rarity ?? undefined, sort }),
          api.myListings(),
          api.watchlist(),
          api.wishlist(),
        ]);
        return { me, listings, mine, watch: new Set(watch), wish };
      }),
    [rarity, sort],
    useFeature('marketplace'),
  );
  const [buying, setBuying] = useState<{ listing: Listing; key: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ tone: 'info' | 'danger'; text: string } | null>(null);

  const act = async (fn: () => Promise<string | void>) => {
    setBusy(true);
    setMsg(null);
    try {
      const text = await fn();
      if (text) setMsg({ tone: 'info', text });
      retry();
    } catch (e) {
      setMsg({ tone: 'danger', text: economyMessage(e) });
    } finally {
      setBusy(false);
    }
  };

  return (
    <EconomyScreen title="Market" feature="marketplace">
      <View style={{ flexDirection: 'row', gap: space.sm, flexWrap: 'wrap' }}>
        <Chip label="Browse" selected={tab === 'browse'} onPress={() => setTab('browse')} />
        <Chip label="My listings" selected={tab === 'mine'} onPress={() => setTab('mine')} />
        <Chip label="Watchlist" selected={tab === 'watch'} onPress={() => setTab('watch')} />
        <Chip label="Wishlist" selected={tab === 'wish'} onPress={() => setTab('wish')} />
      </View>
      {msg && <Notice tone={msg.tone} title={msg.text} />}
      <RemoteView state={data} retry={retry}>
        {({ me, listings, mine, watch, wish }) => {
          if (tab === 'browse' || tab === 'watch') {
            const shown = tab === 'watch' ? listings.filter((l) => watch.has(l.id)) : listings;
            return (
              <>
                {tab === 'browse' && (
                  <View style={{ flexDirection: 'row', gap: space.xs, flexWrap: 'wrap' }}>
                    <Chip label="All" selected={rarity === null} onPress={() => setRarity(null)} />
                    {RARITIES.map((r) => (
                      <Chip key={r} label={RARITY_LABELS[r]} selected={rarity === r} onPress={() => setRarity(r)} />
                    ))}
                    <Chip label={sort === 'price_asc' ? 'Lowest price' : 'Newest'} selected={false} onPress={() => setSort((s) => (s === 'price_asc' ? 'newest' : 'price_asc'))} />
                  </View>
                )}
                {!me.trade.eligible && (
                  <Notice
                    tone="info"
                    title="Browsing only for now"
                    body={me.trade.reason === 'account_too_new' ? 'Trading opens once your account is a day old.' : 'Trading opens after 3 verified discoveries.'}
                  />
                )}
                {shown.length === 0 ? (
                  <EmptyState icon="market" title={tab === 'watch' ? 'Nothing watched' : 'No listings'} body={tab === 'watch' ? 'Tap the eye on a listing to follow it.' : 'Try another filter.'} />
                ) : (
                  shown.map((l) => (
                    <Panel key={l.id} style={{ gap: space.sm }}>
                      <CollectibleRow
                        item={l}
                        onPress={() => router.push({ pathname: '/economy/collectible/[id]', params: { id: l.collectibleId } })}
                        right={<Vc amount={l.price} />}
                      />
                      <View style={{ flexDirection: 'row', gap: space.sm, alignItems: 'center' }}>
                        <Txt variant="small" color={colors.textFaint} style={{ flex: 1 }}>
                          {l.seller ? `@${l.seller}` : 'Private collector'}
                        </Txt>
                        <Button
                          label={watch.has(l.id) ? 'Watching' : 'Watch'}
                          icon="eye"
                          compact
                          variant="ghost"
                          disabled={busy}
                          onPress={() => void act(() => economy.authed((api) => api.setWatch(l.id, !watch.has(l.id))).then(() => undefined))}
                        />
                        {me.trade.eligible && (
                          <Button label="Buy" compact disabled={busy || me.balance < l.price} onPress={() => setBuying({ listing: l, key: newIdempotencyKey() })} />
                        )}
                      </View>
                      {buying?.listing.id === l.id && (
                        <View style={{ gap: space.sm }}>
                          <Txt variant="small" color={colors.textMuted}>
                            Buy for {l.price.toLocaleString()} VC? Your balance after: {(me.balance - l.price).toLocaleString()} VC.
                          </Txt>
                          <Button
                            label="Confirm purchase"
                            loading={busy}
                            onPress={() =>
                              void act(async () => {
                                await economy.authed((api) => api.buyListing(l.id, l.price, buying.key));
                                setBuying(null);
                                return 'Bought. It is in your garage albums.';
                              })
                            }
                          />
                          <Button label="Cancel" variant="ghost" compact onPress={() => setBuying(null)} />
                        </View>
                      )}
                    </Panel>
                  ))
                )}
              </>
            );
          }
          if (tab === 'mine') {
            return mine.length === 0 ? (
              <EmptyState icon="market" title="Nothing listed" body="List a collectible from its page in your garage albums." />
            ) : (
              mine.map((l) => (
                <CollectibleRow
                  key={l.id}
                  item={l}
                  onPress={() => router.push({ pathname: '/economy/collectible/[id]', params: { id: l.collectibleId } })}
                  right={<Vc amount={l.price} />}
                />
              ))
            );
          }
          return wish.length === 0 ? (
            <EmptyState icon="heart" title="Wishlist is empty" body="Add cars you want from a vehicle page or the list below." />
          ) : (
            wish.map((id) => {
              const v = catalog.getVehicle(id);
              return v ? (
                <VehicleRow
                  key={id}
                  vehicle={v}
                  right={
                    <Button
                      label="Remove"
                      variant="ghost"
                      compact
                      onPress={() => void act(() => economy.authed((api) => api.setWishlist(id, false)).then(() => undefined))}
                    />
                  }
                />
              ) : null;
            })
          );
        }}
      </RemoteView>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
        <Icon name="shield" size={14} color={colors.textFaint} />
        <Txt variant="small" color={colors.textFaint} style={{ flex: 1 }}>
          Market trades use VYNR Credits only. Credits can never be bought or cashed out.
        </Txt>
      </View>
    </EconomyScreen>
  );
}
