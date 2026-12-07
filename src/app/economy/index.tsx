import { router } from 'expo-router';
import { View } from 'react-native';

import { EconomyScreen, HubLink, RemoteView, Vc } from '@/components/economy';
import { Notice, Panel, StatTile, Txt } from '@/components/ui';
import { useEconomyConfig, useFeature, useRemote } from '@/economy/hooks';
import { economy } from '@/economy/runtime';
import { colors, space } from '@/theme/tokens';

/**
 * The collection hub: wallet, garage albums, crates, showroom, market,
 * season, customisation, profile and VYNR Black. Every number comes from the
 * server; each entry appears only when its feature flag is on.
 */
export default function CollectionHub() {
  const cfg = useEconomyConfig();
  const crates = useFeature('crates');
  const market = useFeature('marketplace');
  const seasons = useFeature('seasons');
  const social = useFeature('social');
  const subs = useFeature('subscriptions');
  const [me, reload] = useRemote(() => economy.authed((api) => api.me()), [cfg.kind]);
  const season = cfg.kind === 'ready' ? cfg.config.seasons[0] : undefined;

  return (
    <EconomyScreen title="Collection" feature="economy">
      <RemoteView state={me} retry={reload}>
        {(m) => (
          <>
            <Panel onPress={() => router.push('/economy/wallet')} accessibilityLabel={`Wallet, ${m.balance} VYNR Credits`} style={{ gap: space.sm }}>
              <Txt variant="label" color={colors.blue}>
                WALLET
              </Txt>
              <Vc amount={m.balance} variant="stat" />
              <Txt variant="small" color={colors.textMuted}>
                VYNR Credits are earned by playing. They can never be bought, sold or exchanged for money.
              </Txt>
            </Panel>
            <View style={{ flexDirection: 'row', gap: space.sm }}>
              <StatTile label="CONFIRMED" value={String(m.stats.discoveries)} sub="discoveries" />
              <StatTile label="OWNED" value={String(m.stats.owned)} sub={`${m.stats.ownedDistinctMakes} makes`} />
              <StatTile label="CATALOG" value={`${m.stats.distinctVehicles}/${m.stats.catalogSize}`} sub="found" />
            </View>
            {!m.trade.eligible && market && (
              <Notice
                tone="info"
                title="Trading opens soon"
                body={m.trade.reason === 'account_too_new' ? 'The market opens once your account is a day old.' : 'Register 3 verified discoveries to open the market.'}
              />
            )}
          </>
        )}
      </RemoteView>

      <HubLink icon="garage" title="Garage albums" body="Your collectibles by manufacturer, with progress" href="/economy/albums" />
      {crates && <HubLink icon="crate" title="Crates" body="Published odds and pity before you open" href="/economy/crates" />}
      {crates && <HubLink icon="search" title="Showroom" body="Buy the exact car you want at a fixed price" href="/economy/showroom" />}
      {market && <HubLink icon="market" title="Market" body="Browse, list, watch and wishlist" href="/economy/market" />}
      {seasons && season ? (
        <HubLink icon="star" title={season.name} body="Season track and achievements" href="/economy/season" />
      ) : (
        <HubLink icon="star" title="Achievements" body="Milestones that earn VYNR Credits" href="/economy/season" />
      )}
      {/* Equipping cosmetics saves them on the collector profile, which is part of the social group. */}
      {social && <HubLink icon="edit" title="Customise" body="Garage environments, scanner skins, frames and titles" href="/economy/customise" />}
      {/* Export and deletion are privacy controls, so this link is always available. */}
      <HubLink
        icon="profile"
        title={social ? 'Collector profile' : 'Collector account'}
        body={social ? 'Handle, public showcase and privacy' : 'Export or delete your collector account'}
        href="/economy/profile"
      />
      {subs && <HubLink icon="bolt" title="VYNR Black" body="Subscription benefits" href="/economy/black" />}
    </EconomyScreen>
  );
}
