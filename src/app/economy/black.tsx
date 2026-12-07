import { View } from 'react-native';

import { EconomyScreen, RemoteView } from '@/components/economy';
import { Icon } from '@/components/Icon';
import { Notice, Panel, Txt } from '@/components/ui';
import { useEconomyConfig, useRemote } from '@/economy/hooks';
import { economy } from '@/economy/runtime';
import { colors, space } from '@/theme/tokens';

/**
 * VYNR Black, entitlement-aware. Purchases need App Store and Google Play
 * products and server verifiers, which do not exist yet, so this screen never
 * shows a buy button until the server reports billing as available. Black never
 * includes VYNR Credits, crates or better odds.
 */
export default function Black() {
  const cfg = useEconomyConfig();
  const black = cfg.kind === 'ready' ? cfg.config.black : null;
  const [ent, retry] = useRemote(() => economy.authed((api) => api.entitlements()));
  return (
    <EconomyScreen title="VYNR Black" feature="economy">
      <RemoteView state={ent} retry={retry}>
        {(e) =>
          e.black ? (
            <Notice tone="info" title="VYNR Black is active" body="Thank you. Your benefits are below." />
          ) : (
            <Notice
              tone="info"
              title={black?.available ? 'Available' : 'Not available yet'}
              body={
                black?.available
                  ? 'Subscribe through the App Store or Google Play.'
                  : 'Subscriptions are not on sale yet. Everything in VYNR that affects collecting, odds or trading is free for everyone.'
              }
            />
          )
        }
      </RemoteView>
      <Panel style={{ gap: space.sm }}>
        <Txt variant="label" color={colors.violet}>
          WHAT BLACK INCLUDES
        </Txt>
        {(black?.benefits ?? []).map((b) => (
          <View key={b} style={{ flexDirection: 'row', gap: space.sm, alignItems: 'flex-start' }}>
            <Icon name="check" size={16} color={colors.violet} />
            <Txt variant="small" style={{ flex: 1 }}>
              {b}
            </Txt>
          </View>
        ))}
      </Panel>
      <Txt variant="small" color={colors.textFaint}>
        Black never includes VYNR Credits, crates, better odds or market advantages.
      </Txt>
    </EconomyScreen>
  );
}
