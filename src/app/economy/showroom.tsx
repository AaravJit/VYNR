import { useMemo, useState } from 'react';
import { StyleSheet, TextInput } from 'react-native';

import { catalog } from '@/catalog';
import { EconomyScreen, Vc } from '@/components/economy';
import { VehicleRow } from '@/components/game';
import { Button, Notice, Panel, Txt } from '@/components/ui';
import { economyMessage } from '@/economy/api';
import { newIdempotencyKey, useEconomyConfig } from '@/economy/hooks';
import { economy } from '@/economy/runtime';
import { colors, radius, space } from '@/theme/tokens';

/** The deterministic alternative to crates: any catalog car at a fixed price by rarity. */
export default function Showroom() {
  const cfg = useEconomyConfig();
  const [q, setQ] = useState('');
  const [selected, setSelected] = useState<string | null>(null);
  const [key, setKey] = useState(newIdempotencyKey);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ tone: 'info' | 'danger'; text: string } | null>(null);
  const prices = cfg.kind === 'ready' ? cfg.config.showroomVc : null;
  const list = useMemo(() => {
    const t = q.trim().toLowerCase();
    return catalog.vehicles.filter((v) => !t || `${catalog.displayName(v)} ${v.generation}`.toLowerCase().includes(t)).slice(0, 40);
  }, [q]);

  const buy = async (vehicleId: string) => {
    setBusy(true);
    setMsg(null);
    try {
      const r = await economy.authed((api) => api.buyShowroom(vehicleId, key));
      setMsg({ tone: 'info', text: `Added #${r.collectible.serial} to your garage. Balance ${r.balance.toLocaleString()} VC.` });
      setSelected(null);
      setKey(newIdempotencyKey());
    } catch (e) {
      setMsg({ tone: 'danger', text: economyMessage(e) });
    } finally {
      setBusy(false);
    }
  };

  return (
    <EconomyScreen title="Showroom" feature="crates">
      <TextInput
        value={q}
        onChangeText={setQ}
        placeholder="Search make, model or generation"
        placeholderTextColor={colors.textFaint}
        style={styles.input}
        accessibilityLabel="Search the showroom"
        autoCorrect={false}
      />
      {msg && <Notice tone={msg.tone} title={msg.text} />}
      {list.map((v) => (
        <Panel key={v.id} style={{ gap: space.sm, padding: 0 }}>
          <VehicleRow
            vehicle={v}
            onPress={() => {
              setSelected((s) => (s === v.id ? null : v.id));
              setKey(newIdempotencyKey());
            }}
            right={prices ? <Vc amount={prices[v.rarity]} /> : undefined}
          />
          {selected === v.id && prices && (
            <Button label={`Buy for ${prices[v.rarity].toLocaleString()} VC`} loading={busy} onPress={() => void buy(v.id)} style={{ margin: space.md, marginTop: 0 }} />
          )}
        </Panel>
      ))}
      <Txt variant="small" color={colors.textFaint}>
        Prices are set by rarity and are the same for everyone.
      </Txt>
    </EconomyScreen>
  );
}

const styles = StyleSheet.create({
  input: { backgroundColor: colors.surfaceRaised, borderRadius: radius.md, borderWidth: 1, borderColor: colors.border, color: colors.text, padding: space.md, fontSize: 16 },
});
