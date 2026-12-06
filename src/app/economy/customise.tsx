import { useState } from 'react';
import { View } from 'react-native';

import { EconomyScreen, RemoteView, Vc } from '@/components/economy';
import { Button, Notice, Panel, SectionHeader, Txt } from '@/components/ui';
import { economyMessage } from '@/economy/api';
import { useEconomyConfig, useRemote } from '@/economy/hooks';
import { economy } from '@/economy/runtime';
import type { Cosmetic, ProfileSettings } from '@/economy/types';
import { colors, space } from '@/theme/tokens';

const KINDS: { kind: Cosmetic['kind']; title: string; field: keyof ProfileSettings }[] = [
  { kind: 'garage_environment', title: 'Garage environments', field: 'environment' },
  { kind: 'scanner_skin', title: 'Scanner skins', field: 'scannerSkin' },
  { kind: 'frame', title: 'Profile frames', field: 'frame' },
  { kind: 'title', title: 'Titles', field: 'title' },
];

/** Cosmetic customisation. Cosmetics never change odds, rewards or market access. */
export default function Customise() {
  const cfg = useEconomyConfig();
  const all = cfg.kind === 'ready' ? cfg.config.cosmetics : [];
  const [data, retry] = useRemote(() => economy.authed((api) => api.me()));
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ tone: 'info' | 'danger'; text: string } | null>(null);
  const [equipped, setEquipped] = useState<Partial<ProfileSettings>>({});

  const act = async (id: string, fn: () => Promise<unknown>, text: string) => {
    setBusy(id);
    setMsg(null);
    try {
      await fn();
      setMsg({ tone: 'info', text });
      retry();
    } catch (e) {
      setMsg({ tone: 'danger', text: economyMessage(e) });
    } finally {
      setBusy(null);
    }
  };

  return (
    <EconomyScreen title="Customise" feature="economy">
      {msg && <Notice tone={msg.tone} title={msg.text} />}
      <RemoteView state={data} retry={retry}>
        {(me) => (
          <>
            {KINDS.map(({ kind, title, field }) => (
              <View key={kind} style={{ gap: space.sm }}>
                <SectionHeader title={title} />
                {all
                  .filter((c) => c.kind === kind)
                  .map((c) => {
                    const usable = me.cosmetics.includes(c.id);
                    const isOn = equipped[field] === c.id;
                    return (
                      <Panel key={c.id} style={{ flexDirection: 'row', alignItems: 'center', gap: space.md }}>
                        <View style={{ flex: 1, gap: 2 }}>
                          <Txt variant="bodyStrong">{c.name}</Txt>
                          <Txt variant="small" color={colors.textFaint}>
                            {c.black ? 'Included with VYNR Black' : c.season ? 'Season reward' : c.priceVc ? 'Shop' : 'Included'}
                          </Txt>
                        </View>
                        {usable ? (
                          <Button
                            label={isOn ? 'Equipped' : 'Equip'}
                            compact
                            variant={isOn ? 'ghost' : 'secondary'}
                            disabled={isOn}
                            loading={busy === c.id}
                            onPress={() =>
                              void act(c.id, async () => {
                                await economy.authed((api) => api.updateProfile({ [field]: c.id }));
                                setEquipped((e) => ({ ...e, [field]: c.id }));
                              }, `${c.name} equipped.`)
                            }
                          />
                        ) : c.priceVc && !c.black ? (
                          <Button
                            label={`${c.priceVc} VC`}
                            compact
                            disabled={me.balance < c.priceVc}
                            loading={busy === c.id}
                            onPress={() => void act(c.id, () => economy.authed((api) => api.buyCosmetic(c.id)), `${c.name} unlocked.`)}
                          />
                        ) : (
                          <Txt variant="label" color={colors.textFaint}>
                            LOCKED
                          </Txt>
                        )}
                      </Panel>
                    );
                  })}
              </View>
            ))}
            <Txt variant="small" color={colors.textFaint}>
              Balance: <Vc amount={me.balance} />
            </Txt>
          </>
        )}
      </RemoteView>
    </EconomyScreen>
  );
}
