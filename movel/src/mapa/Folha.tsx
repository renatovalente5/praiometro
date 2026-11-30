// A folha de baixo do mapa: o nome da zona que está no ecrã, a resposta à pergunta, os atalhos das zonas
// (fazem o papel da antiga lista das Regiões) e as praias à vista, das melhores para as piores.
// Três alturas: baixa (só o cabeçalho e os atalhos), média e aberta. Muda-se arrastando o cabeçalho ou com um
// toque na pega. O fundo da folha NÃO é um Pressable: no iPhone, um Pressable à volta de uma lista não a
// deixa rolar.
import { useEffect, useRef } from 'react';
import { FlatList, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { LinhaPraia } from '../componentes/Linhas';
import { T } from '../componentes/Texto';
import type { Cor } from '../marca';
import { useTema } from '../marca';
import type { Veredicto } from '../previsao';
import type { Praia } from '../praias';
import { idDe } from '../praias';

export type LinhaDoMapa = { p: Praia; nota?: { cor: Cor; nota: number | null }; sub?: string; escolhida?: boolean };

type Props = {
  altura: number;
  base: number;
  aberta: boolean;
  reduzir: boolean;
  titulo: string;
  sub: string;
  chips: { texto: string; fazer: () => void }[];
  linhas: LinhaDoMapa[];
  vazio?: string;
  acao?: { texto: string; fazer: () => void };
  subir: () => void;
  descer: () => void;
  alternar: () => void;
};

export function FolhaDoMapa({ altura, base, aberta, reduzir, titulo, sub, chips, linhas, vazio, acao, subir, descer, alternar }: Props) {
  const t = useTema();
  const h = useSharedValue(altura);
  useEffect(() => {
    h.value = reduzir ? altura : withTiming(altura, { duration: 260 });
  }, [altura, reduzir, h]);
  const estilo = useAnimatedStyle(() => ({ height: h.value }));

  // Arrastar o cabeçalho para cima ou para baixo; um toque sem arrastar abre ou fecha.
  const inicio = useRef(0);
  const lista = useRef<FlatList<LinhaDoMapa>>(null);
  const primeira = linhas[0] ? idDe(linhas[0].p) + (linhas[0].escolhida ? '*' : '') : '';
  useEffect(() => { lista.current?.scrollToOffset({ offset: 0, animated: false }); }, [primeira]);

  return (
    <Animated.View style={[s.folha, { backgroundColor: t.carta, shadowColor: '#0B3954' }, estilo]}>
      <View
        onStartShouldSetResponder={() => true}
        onResponderGrant={(e) => { inicio.current = e.nativeEvent.pageY; }}
        onResponderRelease={(e) => {
          const dy = e.nativeEvent.pageY - inicio.current;
          if (dy < -24) subir();
          else if (dy > 24) descer();
          else alternar();
        }}
        accessible
        accessibilityRole="button"
        accessibilityLabel={aberta ? 'Mostrar menos da lista' : 'Mostrar mais da lista'}
        onAccessibilityTap={alternar}
        style={s.cabeca}
      >
        <View style={[s.pega, { backgroundColor: t.borda }]} />
        <T peso="extrabold" tamanho={21} altura={26} numberOfLines={1} accessibilityRole="header">{titulo}</T>
        <T tamanho={14} cor={t.tinta2} numberOfLines={1}>{sub}</T>
      </View>

      {acao ? (
        <Pressable onPress={acao.fazer} accessibilityRole="button" style={({ pressed }) => [s.acao, { backgroundColor: t.marca }, pressed && { opacity: 0.85 }]}>
          <T peso="bold" tamanho={14} cor={t.sobreMarca}>{acao.texto}</T>
        </Pressable>
      ) : null}

      {chips.length ? (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.chips} style={{ flexGrow: 0 }}>
          {chips.map((c) => (
            <Pressable key={c.texto} onPress={c.fazer} accessibilityRole="button"
              style={({ pressed }) => [s.chip, { backgroundColor: t.fundo, borderColor: t.borda }, pressed && { opacity: 0.7 }]}>
              <T peso="semibold" tamanho={14}>{c.texto}</T>
            </Pressable>
          ))}
        </ScrollView>
      ) : null}

      {vazio ? <T tamanho={14} cor={t.tinta2} style={s.vazio}>{vazio}</T> : null}

      {linhas.length ? (
        <FlatList
          ref={lista}
          data={linhas}
          keyExtractor={(l) => idDe(l.p) + (l.escolhida ? '*' : '')}
          contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: base + 8 }}
          renderItem={({ item, index }) => (
            <View style={item.escolhida ? [s.escolhida, { backgroundColor: t.carta2 }] : null}>
              <LinhaPraia p={item.p} v={item.nota ? ({ ...item.nota, vetos: [] } as Veredicto) : undefined}
                sub={item.sub} ultima={index === linhas.length - 1 || !!item.escolhida || !!linhas[index + 1]?.escolhida} />
            </View>
          )}
        />
      ) : null}
    </Animated.View>
  );
}

const s = StyleSheet.create({
  folha: {
    position: 'absolute', left: 0, right: 0, bottom: 0, borderTopLeftRadius: 26, borderTopRightRadius: 26, overflow: 'hidden',
    shadowOpacity: 0.16, shadowRadius: 18, shadowOffset: { width: 0, height: -6 }, elevation: 12,
  },
  cabeca: { paddingHorizontal: 20, paddingTop: 8, paddingBottom: 8 },
  pega: { alignSelf: 'center', width: 38, height: 5, borderRadius: 3, marginBottom: 8 },
  chips: { gap: 8, paddingHorizontal: 20, paddingBottom: 10 },
  chip: { borderWidth: StyleSheet.hairlineWidth, borderRadius: 999, paddingHorizontal: 13, height: 36, justifyContent: 'center' },
  vazio: { paddingHorizontal: 20, paddingTop: 2 },
  acao: { alignSelf: 'flex-start', marginLeft: 20, marginBottom: 8, paddingHorizontal: 14, height: 36, borderRadius: 18, justifyContent: 'center' },
  escolhida: { borderRadius: 16, marginHorizontal: -8, paddingHorizontal: 8 },
});
