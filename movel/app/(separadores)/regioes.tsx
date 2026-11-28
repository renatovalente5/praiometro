// REGIÕES: as sete regiões, de norte para sul e depois as ilhas.
import { router } from 'expo-router';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { IconeSeguir } from '../../src/componentes/Icones';
import { Grupo, Titulo } from '../../src/componentes/Linhas';
import { T } from '../../src/componentes/Texto';
import { useTema } from '../../src/marca';
import { PRAIAS, REGIOES } from '../../src/praias';

export default function Regioes() {
  const t = useTema();
  const topo = useSafeAreaInsets().top;
  return (
    <ScrollView style={{ backgroundColor: t.fundo }} contentContainerStyle={{ paddingTop: topo + 8, paddingHorizontal: 20, paddingBottom: 130 }}>
      <Titulo>Regiões</Titulo>
      <Grupo>
        {REGIOES.map((r, i) => {
          const todas = PRAIAS.filter((p) => p.r === r);
          const rio = todas.filter((p) => !p.m).length;
          return (
            <Pressable key={r} onPress={() => router.push({ pathname: '/regiao/[nome]', params: { nome: r } })} accessibilityRole="button"
              style={({ pressed }) => [s.linha, i < REGIOES.length - 1 && { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: t.borda }, pressed && { opacity: 0.7 }]}>
              <View style={{ flex: 1 }}>
                <T peso="semibold" tamanho={17}>{r}</T>
                <T tamanho={13} cor={t.tinta2}>{todas.length} praias{rio ? ' · ' + rio + ' de rio' : ''}</T>
              </View>
              <IconeSeguir cor={t.tinta3} />
            </Pressable>
          );
        })}
      </Grupo>
    </ScrollView>
  );
}

const s = StyleSheet.create({
  linha: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 14, minHeight: 64 },
});
