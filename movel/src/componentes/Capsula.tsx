// A barra de baixo: uma cápsula de largura fixa a flutuar, só com os desenhos (os nomes ficam
// para o leitor de ecrã). O separador actual numa pastilha.
import type { BottomTabBarProps } from 'expo-router/tabs';
import type { ReactElement } from 'react';
import * as Haptics from 'expo-haptics';
import { Platform, Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTema } from '../marca';
import { IconeHoje, IconeLupa, IconeMapa } from './Icones';

const DESENHO: Record<string, (p: { cor: string; tamanho?: number }) => ReactElement> = {
  index: IconeHoje,
  regioes: IconeMapa,
  procurar: IconeLupa,
};
const NOME: Record<string, string> = { index: 'Hoje', regioes: 'Regiões', procurar: 'Procurar' };

export function Capsula({ state, emitter, navigateToTab }: BottomTabBarProps) {
  const t = useTema();
  const baixo = useSafeAreaInsets().bottom;
  return (
    <View pointerEvents="box-none" style={[s.fora, { bottom: Math.max(baixo, 12) + 4 }]}>
      <View style={[s.capsula, { backgroundColor: t.capsula, borderColor: t.borda }]}>
        {state.routes.map((r, i) => {
          const actual = state.index === i;
          const Desenho = DESENHO[r.name] ?? IconeHoje;
          return (
            <Pressable
              key={r.key}
              accessibilityRole="tab"
              accessibilityLabel={NOME[r.name] ?? r.name}
              accessibilityState={{ selected: actual }}
              onPress={() => {
                const e = emitter.emit({ type: 'tabPress', target: r.key, canPreventDefault: true });
                if (!actual && !e.defaultPrevented) {
                  if (Platform.OS === 'ios') Haptics.selectionAsync().catch(() => {});
                  navigateToTab(r.key);
                }
              }}
              style={[s.botao, actual && { backgroundColor: t.capsulaOn }]}
            >
              <Desenho cor={actual ? t.marca : t.tinta3} tamanho={24} />
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  fora: { position: 'absolute', left: 0, right: 0, alignItems: 'center' },
  capsula: {
    width: 272, height: 62, borderRadius: 31, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    paddingHorizontal: 6, borderWidth: StyleSheet.hairlineWidth,
    shadowColor: '#0B3954', shadowOpacity: 0.16, shadowRadius: 18, shadowOffset: { width: 0, height: 8 }, elevation: 10,
  },
  botao: { width: 78, height: 50, borderRadius: 25, alignItems: 'center', justifyContent: 'center' },
});
