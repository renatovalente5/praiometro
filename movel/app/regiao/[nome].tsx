// As praias de uma região, de norte para sul.
import { router, useLocalSearchParams } from 'expo-router';
import { FlatList, Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { IconeVoltar } from '../../src/componentes/Icones';
import { LinhaPraia } from '../../src/componentes/Linhas';
import { T } from '../../src/componentes/Texto';
import { RAIO, useTema } from '../../src/marca';
import { idDe, praiasDaRegiao } from '../../src/praias';

export default function Regiao() {
  const t = useTema();
  const topo = useSafeAreaInsets().top;
  const { nome } = useLocalSearchParams<{ nome: string }>();
  const lista = praiasDaRegiao(String(nome));
  return (
    <FlatList
      style={{ backgroundColor: t.fundo }}
      contentContainerStyle={{ paddingTop: topo + 8, paddingHorizontal: 20, paddingBottom: 60 }}
      data={lista}
      keyExtractor={idDe}
      ListHeaderComponent={
        <View style={{ marginBottom: 12 }}>
          <Pressable onPress={() => router.back()} accessibilityRole="button" accessibilityLabel="Voltar"
            style={[s.circulo, { backgroundColor: t.carta }]}><IconeVoltar cor={t.tinta} /></Pressable>
          <T peso="extrabold" tamanho={34} altura={40} style={{ marginTop: 14 }}>{String(nome)}</T>
          <T tamanho={14} cor={t.tinta2}>{lista.length} praias, de norte para sul</T>
        </View>
      }
      renderItem={({ item, index }) => (
        <View style={[{ backgroundColor: t.carta, paddingHorizontal: 16 },
          index === 0 && { borderTopLeftRadius: RAIO.grupo, borderTopRightRadius: RAIO.grupo },
          index === lista.length - 1 && { borderBottomLeftRadius: RAIO.grupo, borderBottomRightRadius: RAIO.grupo }]}>
          <LinhaPraia p={item} ultima={index === lista.length - 1} />
        </View>
      )}
    />
  );
}

const s = StyleSheet.create({
  circulo: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
});
