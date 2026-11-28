// Os seis dias: o nome, o mostrador pequeno, a nota e a palavra. Toca-se para mudar de dia.
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { RAIO, useTema } from '../marca';
import type { Avaliacao } from '../previsao';
import { nomeDiaLongo, palavraDoDia } from '../textos';
import { Mostrador } from './Mostrador';
import { T } from './Texto';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function Dias({ dias, avaliacoes, escolhido, escolher }: { dias: any[]; avaliacoes: Avaliacao[]; escolhido: number; escolher: (i: number) => void }) {
  const t = useTema();
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, paddingVertical: 4, paddingHorizontal: 2 }}
      accessibilityRole="tablist">
      {dias.map((d, i) => {
        const a = avaliacoes[i];
        const v = a && a.v;
        const sel = i === escolhido;
        const pal = palavraDoDia(a, i);
        return (
          <Pressable key={d.dia} onPress={() => escolher(i)} accessibilityRole="tab" accessibilityState={{ selected: sel }}
            accessibilityLabel={nomeDiaLongo(d.dia, i) + ', ' + pal.toLowerCase() + (v && v.nota != null ? ', nota ' + v.nota + ' em 100' : '')}
            style={[s.dia, { backgroundColor: sel ? t.carta2 : t.carta, borderColor: sel ? t.marca : t.borda, borderWidth: sel ? 2 : StyleSheet.hairlineWidth }]}>
            <T peso="bold" tamanho={14}>{nomeDiaLongo(d.dia, i)}</T>
            <View style={{ marginTop: 4 }}>
              <Mostrador nota={v ? v.nota : null} cor={v ? v.cor : 'vermelho'} n={11} rp={4.2} rs={9.5} largura={50} />
            </View>
            <T peso="extrabold" tamanho={22} altura={26} numeros>{v && v.nota != null ? v.nota : '–'}</T>
            <T peso="semibold" tamanho={11.5} altura={14} cor={v ? t.ver[v.cor].palavra : t.tinta2} style={{ textAlign: 'center' }} numberOfLines={2}>{pal}</T>
          </Pressable>
        );
      })}
    </ScrollView>
  );
}

const s = StyleSheet.create({
  dia: { width: 88, alignItems: 'center', paddingTop: 12, paddingBottom: 10, paddingHorizontal: 4, borderRadius: RAIO.grupo, gap: 2 },
});
