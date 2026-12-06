import { useState } from 'react';
import { View } from 'react-native';

import { EconomyScreen, RemoteView } from '@/components/economy';
import { Button, Notice, Panel, ProgressBar, SectionHeader, Txt } from '@/components/ui';
import { economyMessage } from '@/economy/api';
import { useEconomyConfig, useFeature, useRemote } from '@/economy/hooks';
import { economy } from '@/economy/runtime';
import { colors, space } from '@/theme/tokens';

/**
 * Season track (free rewards for everyone; the VYNR Black track is cosmetic
 * only) and achievements. Claims are validated by the server.
 */
export default function Season() {
  const cfg = useEconomyConfig();
  const seasons = useFeature('seasons');
  const season = cfg.kind === 'ready' ? cfg.config.seasons[0] : undefined;
  const cosmetics = cfg.kind === 'ready' ? cfg.config.cosmetics : [];
  const [data, retry] = useRemote(
    () =>
      economy.authed(async (api) => ({
        progress: season && seasons ? await api.season(season.id) : null,
        achievements: await api.achievements(),
        me: await api.me(),
      })),
    [season?.id, seasons],
  );
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ tone: 'info' | 'danger'; text: string } | null>(null);
  const claim = async (id: string, fn: () => Promise<unknown>, done: string) => {
    setBusy(id);
    setMsg(null);
    try {
      await fn();
      setMsg({ tone: 'info', text: done });
      retry();
    } catch (e) {
      setMsg({ tone: 'danger', text: economyMessage(e) });
    } finally {
      setBusy(null);
    }
  };
  const cosmeticName = (id?: string) => cosmetics.find((c) => c.id === id)?.name ?? id ?? '';

  return (
    <EconomyScreen title={season?.name ?? 'Progress'} feature="economy">
      {msg && <Notice tone={msg.tone} title={msg.text} />}
      <RemoteView state={data} retry={retry}>
        {({ progress, achievements, me }) => (
          <>
            {progress && (
              <>
                <Panel style={{ gap: space.sm }}>
                  <Txt variant="label" color={colors.violet}>
                    SEASON XP
                  </Txt>
                  <Txt variant="stat">{progress.xp.toLocaleString()}</Txt>
                  <Txt variant="small" color={colors.textMuted}>
                    Verified discoveries earn season XP; cars that match the season theme earn double. Ends {new Date(progress.season.endsAt).toLocaleDateString()}.
                  </Txt>
                </Panel>
                {progress.season.tiers.map((t) => {
                  const reached = progress.xp >= t.xp;
                  const has = (track: 'free' | 'premium') => progress.claims.some((c) => c.tier === t.tier && c.track === track);
                  return (
                    <Panel key={t.tier} style={{ gap: space.sm, opacity: reached ? 1 : 0.75 }}>
                      <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                        <Txt variant="h3">Tier {t.tier}</Txt>
                        <Txt variant="mono" color={colors.textMuted}>
                          {t.xp.toLocaleString()} XP
                        </Txt>
                      </View>
                      {!reached && <ProgressBar value={progress.xp / t.xp} color={colors.violet} height={4} />}
                      {t.free && (
                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
                          <Txt variant="small" style={{ flex: 1 }}>
                            Free: {t.free.vc ? `${t.free.vc} VC` : ''}
                            {t.free.vc && t.free.cosmetic ? ' + ' : ''}
                            {cosmeticName(t.free.cosmetic)}
                          </Txt>
                          {has('free') ? (
                            <Txt variant="label" color={colors.success}>
                              CLAIMED
                            </Txt>
                          ) : (
                            <Button
                              label="Claim"
                              compact
                              disabled={!reached}
                              loading={busy === `f${t.tier}`}
                              onPress={() => void claim(`f${t.tier}`, () => economy.authed((api) => api.claimSeasonTier(progress.season.id, t.tier, 'free')), 'Reward claimed.')}
                            />
                          )}
                        </View>
                      )}
                      {t.premium && (
                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
                          <Txt variant="small" color={colors.textMuted} style={{ flex: 1 }}>
                            Black: {cosmeticName(t.premium.cosmetic)} (cosmetic)
                          </Txt>
                          {has('premium') ? (
                            <Txt variant="label" color={colors.success}>
                              CLAIMED
                            </Txt>
                          ) : me.black ? (
                            <Button
                              label="Claim"
                              compact
                              disabled={!reached}
                              loading={busy === `p${t.tier}`}
                              onPress={() => void claim(`p${t.tier}`, () => economy.authed((api) => api.claimSeasonTier(progress.season.id, t.tier, 'premium')), 'Reward claimed.')}
                            />
                          ) : (
                            <Txt variant="label" color={colors.textFaint}>
                              BLACK
                            </Txt>
                          )}
                        </View>
                      )}
                    </Panel>
                  );
                })}
              </>
            )}
            <SectionHeader title="Achievements" />
            {achievements.map((a) => (
              <Panel key={a.id} style={{ flexDirection: 'row', alignItems: 'center', gap: space.md }}>
                <View style={{ flex: 1, gap: 2 }}>
                  <Txt variant="bodyStrong">{a.name}</Txt>
                  <Txt variant="small" color={colors.textMuted}>
                    {a.description} · {a.rewardVc} VC
                  </Txt>
                </View>
                {a.claimed ? (
                  <Txt variant="label" color={colors.success}>
                    CLAIMED
                  </Txt>
                ) : (
                  <Button
                    label="Claim"
                    compact
                    disabled={!a.complete}
                    loading={busy === a.id}
                    onPress={() => void claim(a.id, () => economy.authed((api) => api.claimAchievement(a.id)), `+${a.rewardVc} VC`)}
                  />
                )}
              </Panel>
            ))}
          </>
        )}
      </RemoteView>
    </EconomyScreen>
  );
}
