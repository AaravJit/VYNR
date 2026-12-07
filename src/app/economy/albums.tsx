import { router } from 'expo-router';
import { useMemo, useState } from 'react';
import { View } from 'react-native';

import { catalog } from '@/catalog';
import { CollectibleRow, EconomyScreen, RemoteView } from '@/components/economy';
import { EmptyState, Panel, ProgressBar, Txt } from '@/components/ui';
import { buildAlbums } from '@/economy/albums';
import { useRemote } from '@/economy/hooks';
import { economy } from '@/economy/runtime';
import { colors, space } from '@/theme/tokens';

/** Garage albums: owned collectibles by manufacturer, with collection progress. */
export default function Albums() {
  const [inv, retry] = useRemote(() => economy.authed((api) => api.inventory()));
  const [open, setOpen] = useState<string | null>(null);
  const albums = useMemo(() => (inv.status === 'ready' ? buildAlbums(inv.data, catalog) : []), [inv]);
  return (
    <EconomyScreen title="Garage albums" feature="economy">
      <RemoteView state={inv} retry={retry}>
        {(items) =>
          items.length === 0 ? (
            <EmptyState icon="garage" title="No collectibles yet" body="A verified first discovery adds a numbered collectible of that car to your garage." />
          ) : (
            albums.map((a) => (
              <View key={a.manufacturerId} style={{ gap: space.sm }}>
                <Panel
                  onPress={() => setOpen((o) => (o === a.manufacturerId ? null : a.manufacturerId))}
                  accessibilityLabel={`${a.name}: ${a.owned} of ${a.total} generations owned`}
                  style={{ gap: space.sm }}
                >
                  <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                    <Txt variant="h3">{a.name}</Txt>
                    <Txt variant="mono" color={colors.textMuted}>
                      {a.owned}/{a.total}
                    </Txt>
                  </View>
                  <ProgressBar value={a.owned / a.total} />
                  <Txt variant="small" color={colors.textFaint}>
                    {a.items.length} collectible{a.items.length === 1 ? '' : 's'}
                  </Txt>
                </Panel>
                {open === a.manufacturerId &&
                  a.items.map((c) => (
                    <CollectibleRow key={c.id} item={c} onPress={() => router.push({ pathname: '/economy/collectible/[id]', params: { id: c.id } })} />
                  ))}
              </View>
            ))
          )
        }
      </RemoteView>
    </EconomyScreen>
  );
}
