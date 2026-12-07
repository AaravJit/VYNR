import { router } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, Switch, TextInput, View } from 'react-native';

import { CollectibleRow, EconomyScreen, RemoteView } from '@/components/economy';
import { Button, Notice, Panel, SectionHeader, Txt } from '@/components/ui';
import { economyMessage } from '@/economy/api';
import { useFeature, useRemote } from '@/economy/hooks';
import { economy } from '@/economy/runtime';
import type { PublicProfile } from '@/economy/types';
import { shareExport } from '@/services/exportService';
import { colors, radius, space } from '@/theme/tokens';

const HANDLE = /^[A-Za-z0-9_]{3,20}$/;

/**
 * Collector profile and account controls. Profiles are private unless the
 * player chooses a handle and makes them public; a public profile shows the
 * handle, showcase and discovery counts only, never a location or account id.
 * Export and deletion act on everything the server holds for this account.
 */
export default function CollectorProfile() {
  const social = useFeature('social');
  const [data, retry] = useRemote(() => economy.authed((api) => api.exportAccount()));
  const [handle, setHandle] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ tone: 'info' | 'danger'; text: string } | null>(null);
  const [lookup, setLookup] = useState('');
  const [found, setFound] = useState<PublicProfile | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const act = async (id: string, fn: () => Promise<string>) => {
    setBusy(id);
    setMsg(null);
    try {
      setMsg({ tone: 'info', text: await fn() });
    } catch (e) {
      setMsg({ tone: 'danger', text: economyMessage(e) });
    } finally {
      setBusy(null);
    }
  };

  return (
    <EconomyScreen title={social ? 'Collector profile' : 'Collector account'} feature="economy">
      {msg && <Notice tone={msg.tone} title={msg.text} />}
      <RemoteView state={data} retry={retry}>
        {(exported) => {
          const account = (exported.account ?? {}) as { handle?: string | null; public_profile?: number };
          const isPublic = account.public_profile === 1;
          return (
            <>
              {social && (
                <Panel style={{ gap: space.sm }}>
                  <Txt variant="label">HANDLE</Txt>
                  <TextInput
                    value={handle}
                    onChangeText={setHandle}
                    placeholder={account.handle ?? 'Choose a handle'}
                    placeholderTextColor={colors.textFaint}
                    autoCapitalize="none"
                    autoCorrect={false}
                    maxLength={20}
                    style={styles.input}
                    accessibilityLabel="Collector handle"
                  />
                  <Button
                    label="Save handle"
                    compact
                    disabled={!HANDLE.test(handle)}
                    loading={busy === 'handle'}
                    onPress={() => void act('handle', async () => (await economy.authed((api) => api.updateProfile({ handle })), retry(), 'Handle saved.'))}
                  />
                  <View style={styles.row}>
                    <View style={{ flex: 1 }}>
                      <Txt variant="bodyStrong">Public profile</Txt>
                      <Txt variant="small" color={colors.textMuted}>
                        Shows your handle, showcase and discovery counts. Never your location or account details.
                      </Txt>
                    </View>
                    <Switch
                      value={isPublic}
                      disabled={busy === 'public' || (!account.handle && !isPublic)}
                      onValueChange={(v) => void act('public', async () => (await economy.authed((api) => api.updateProfile({ public: v })), retry(), v ? 'Profile is public.' : 'Profile is private.'))}
                      accessibilityLabel="Public profile"
                      trackColor={{ true: colors.accent, false: colors.border }}
                    />
                  </View>
                </Panel>
              )}

              {social && (
                <>
                  <SectionHeader title="Find a collector" />
                  <Panel style={{ gap: space.sm }}>
                    <TextInput
                      value={lookup}
                      onChangeText={setLookup}
                      placeholder="Handle"
                      placeholderTextColor={colors.textFaint}
                      autoCapitalize="none"
                      autoCorrect={false}
                      style={styles.input}
                      accessibilityLabel="Collector handle to look up"
                    />
                    <Button
                      label="View profile"
                      compact
                      variant="secondary"
                      disabled={!HANDLE.test(lookup)}
                      loading={busy === 'lookup'}
                      onPress={() =>
                        void act('lookup', async () => {
                          setFound(await economy.authed((api) => api.publicProfile(lookup)));
                          return `@${lookup}`;
                        })
                      }
                    />
                    {found && (
                      <View style={{ gap: space.sm }}>
                        <Txt variant="h3">
                          @{found.handle}
                          {found.title ? ` · ${found.title}` : ''}
                        </Txt>
                        <Txt variant="small" color={colors.textMuted}>
                          {found.stats.distinctVehicles} cars found · {found.stats.distinctMakes} makes · {found.stats.owned} owned
                        </Txt>
                        {found.showcase.map((c) => (
                          <CollectibleRow key={c.id} item={c} onPress={() => router.push({ pathname: '/economy/collectible/[id]', params: { id: c.id } })} />
                        ))}
                        <View style={{ flexDirection: 'row', gap: space.sm }}>
                          <Button label="Block" compact variant="ghost" onPress={() => void act('block', async () => (await economy.authed((api) => api.block(found.handle)), setFound(null), 'Blocked.'))} />
                          <Button
                            label="Report name"
                            compact
                            variant="ghost"
                            onPress={() => void act('report', async () => (await economy.authed((api) => api.report(found.handle, 'offensive_name')), 'Reported. Thank you.'))}
                          />
                        </View>
                      </View>
                    )}
                  </Panel>
                </>
              )}

              <SectionHeader title="Your collector account" />
              <Panel style={{ gap: space.sm }}>
                <Txt variant="small" color={colors.textMuted}>
                  Your collector account is anonymous. Its key is kept in this phone’s secure storage, so deleting the app or changing phone starts a new account.
                </Txt>
                <Button
                  label="Export server data"
                  icon="download"
                  variant="secondary"
                  loading={busy === 'export'}
                  onPress={() => void act('export', async () => ((await shareExport(exported)) === 'shared' ? 'Export ready.' : 'Sharing is not available on this device.'))}
                />
                {confirmDelete ? (
                  <Button
                    label="Delete collector account for good"
                    variant="danger"
                    icon="trash"
                    loading={busy === 'delete'}
                    onPress={() =>
                      void act('delete', async () => {
                        await economy.authed((api) => api.deleteAccount());
                        await economy.account.forget();
                        setTimeout(() => router.dismissTo('/'), 800);
                        return 'Collector account deleted. Your local garage on this phone is unchanged.';
                      })
                    }
                  />
                ) : (
                  <Button label="Delete collector account…" variant="ghost" onPress={() => setConfirmDelete(true)} />
                )}
              </Panel>
            </>
          );
        }}
      </RemoteView>
    </EconomyScreen>
  );
}

const styles = StyleSheet.create({
  input: { backgroundColor: colors.surfaceRaised, borderRadius: radius.md, borderWidth: 1, borderColor: colors.border, color: colors.text, padding: space.md, fontSize: 16 },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.md },
});
