import { useState } from 'react';
import { View } from 'react-native';

import { EconomyScreen, RemoteView, Vc } from '@/components/economy';
import { Button, Divider, Panel, Txt } from '@/components/ui';
import { economyMessage } from '@/economy/api';
import { useRemote } from '@/economy/hooks';
import { economy } from '@/economy/runtime';
import type { LedgerEntry } from '@/economy/types';
import { colors, space } from '@/theme/tokens';

const REASONS: Record<string, string> = {
  discovery: 'First discovery',
  repeat_discovery: 'Repeat discovery',
  achievement: 'Achievement',
  season: 'Season reward',
  crate: 'Crate opened',
  showroom: 'Showroom purchase',
  market_sale: 'Market sale',
  market_purchase: 'Market purchase',
  operator_grant: 'Adjustment by VYNR',
  account_deleted: 'Account deleted',
  scrap: 'Scrapped a collectible',
  cosmetic: 'Customisation',
};

/** Balance and the full transaction history from the server ledger (balance always equals the sum of entries). */
export default function Wallet() {
  const [first, retry] = useRemote(() => economy.authed(async (api) => ({ me: await api.me(), ledger: await api.ledger() })));
  const [more, setMore] = useState<LedgerEntry[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  return (
    <EconomyScreen title="Wallet" feature="economy">
      <RemoteView state={first} retry={retry}>
        {({ me, ledger }) => {
          const all = [...ledger, ...more];
          const loadMore = async () => {
            const last = all[all.length - 1];
            if (!last || busy) return;
            setBusy(true);
            setError(null);
            try {
              const next = await economy.authed((api) => api.ledger(last.id));
              setMore((m) => [...m, ...next]);
              if (next.length === 0) setDone(true);
            } catch (e) {
              setError(economyMessage(e));
            } finally {
              setBusy(false);
            }
          };
          return (
            <>
              <Panel style={{ gap: space.xs }}>
                <Txt variant="label" color={colors.blue}>
                  BALANCE
                </Txt>
                <Vc amount={me.balance} variant="stat" />
              </Panel>
              <Panel style={{ gap: space.sm }}>
                {all.length === 0 ? (
                  <Txt variant="small" color={colors.textMuted}>
                    No transactions yet. Verified discoveries earn your first credits.
                  </Txt>
                ) : (
                  all.map((e, i) => (
                    <View key={e.id} style={{ gap: space.sm }}>
                      {i > 0 && <Divider />}
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.md }}>
                        <View style={{ flex: 1 }}>
                          <Txt variant="bodyStrong">{REASONS[e.reason] ?? e.reason}</Txt>
                          <Txt variant="small" color={colors.textFaint}>
                            {new Date(e.createdAt).toLocaleDateString()} · balance {e.balanceAfter.toLocaleString()} VC
                          </Txt>
                        </View>
                        <Vc amount={e.delta} signed />
                      </View>
                    </View>
                  ))
                )}
              </Panel>
              {error && <Txt color={colors.danger}>{error}</Txt>}
              {all.length >= 30 && !done && <Button label="Load more" variant="secondary" loading={busy} onPress={() => void loadMore()} />}
            </>
          );
        }}
      </RemoteView>
    </EconomyScreen>
  );
}
