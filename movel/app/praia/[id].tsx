// A PRAIA: o mostrador do dia, a manhã e a tarde, os seis dias, a maré e os avisos.
import * as Haptics from 'expo-haptics';
import { router, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Linking, Platform, Pressable, ScrollView, StyleSheet, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Dias } from '../../src/componentes/Dias';
import { IconeAlfinete, IconeBandeira, IconeEstrela, IconeTriangulo, IconeVoltar } from '../../src/componentes/Icones';
import { MareCurva } from '../../src/componentes/MareCurva';
import { Mostrador } from '../../src/componentes/Mostrador';
import { Partes } from '../../src/componentes/Partes';
import { T } from '../../src/componentes/Texto';
import { LIMITE, useFavoritos } from '../../src/favoritos';
import { RAIO, useTema } from '../../src/marca';
import { Previsao, previsaoDe } from '../../src/previsao';
import { praiaPorId } from '../../src/praias';
import { hora, mareDoDia, nomeDiaLongo, palavraDoDia } from '../../src/textos';

// O mapa do telemóvel com o caminho até à praia: o da Apple no iPhone, o que a pessoa usar no Android.
function caminhoPara(la: number, lo: number, nome: string): string {
  if (Platform.OS === 'ios') return 'https://maps.apple.com/?daddr=' + la + ',' + lo + '&q=' + encodeURIComponent(nome);
  if (Platform.OS === 'android') return 'geo:0,0?q=' + la + ',' + lo + '(' + encodeURIComponent(nome) + ')';
  return 'https://www.google.com/maps/dir/?api=1&destination=' + la + ',' + lo;
}

export default function EcraPraia() {
  const t = useTema();
  const topo = useSafeAreaInsets().top;
  const { width } = useWindowDimensions();
  const { id } = useLocalSearchParams<{ id: string }>();
  const praia = praiaPorId(String(id));
  const { tem, alternar } = useFavoritos();
  const [prev, setPrev] = useState<Previsao | null>(null);
  const [erro, setErro] = useState(false);
  const [dia, setDia] = useState(0);
  const [aviso, setAviso] = useState('');

  const carregar = useCallback(async () => {
    if (!praia) return;
    setErro(false);
    try { setPrev(await previsaoDe(praia)); setDia(0); } catch { setErro(true); }
  }, [praia]);
  useEffect(() => { carregar(); }, [carregar]);

  if (!praia) {
    return <View style={[s.centro, { backgroundColor: t.fundo }]}><T>Não encontrei esta praia.</T></View>;
  }
  const guardada = tem(praia);
  const a = prev?.avaliacoes[dia];
  const v = a?.v;
  const mare = prev ? mareDoDia(prev.dias, dia) : null;
  const larguraCartao = width - 40;
  const sitio = [praia.c, praia.r, praia.m ? null : 'praia de rio'].filter(Boolean).join(' · ');

  return (
    <ScrollView style={{ backgroundColor: t.fundo }} contentContainerStyle={{ paddingTop: topo + 8, paddingHorizontal: 20, paddingBottom: 48 }}>
      <View style={s.barra}>
        <Pressable onPress={() => router.back()} accessibilityRole="button" accessibilityLabel="Voltar" style={[s.circulo, { backgroundColor: t.carta }]}>
          <IconeVoltar cor={t.tinta} />
        </Pressable>
        <Pressable accessibilityRole="button" accessibilityLabel={'Guardar ' + praia.n + ' nas tuas praias'} accessibilityState={{ selected: guardada }}
          onPress={async () => {
            const r = await alternar(praia);
            if (Platform.OS === 'ios') Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
            setAviso(r === 'cheio' ? 'Já tens ' + LIMITE + ' praias guardadas. Tira uma para guardares esta.' : '');
          }}
          style={[s.circulo, { backgroundColor: t.carta }]}>
          <IconeEstrela cor={guardada ? (t.escuro ? t.sol : '#B87400') : t.tinta2} cheia={guardada} />
        </Pressable>
      </View>
      {aviso ? <T tamanho={14} cor={t.ver.amarelo.palavra} style={{ marginTop: 10 }}>{aviso}</T> : null}

      <T peso="extrabold" tamanho={30} altura={36} style={{ marginTop: 14 }}>{praia.n}</T>
      <T tamanho={15} cor={t.tinta2}>{sitio}</T>
      {/* Para lá chegar, o mapa do próprio telemóvel (o da app não tem ruas). Nada sai daqui sem o toque. */}
      <Pressable onPress={() => Linking.openURL(caminhoPara(praia.la, praia.lo, praia.n)).catch(() => {})} accessibilityRole="link"
        style={({ pressed }) => [s.chegar, { backgroundColor: t.carta }, pressed && { opacity: 0.7 }]}>
        <IconeAlfinete cor={t.marca} tamanho={18} />
        <T peso="semibold" tamanho={15} cor={t.marca}>Como lá chegar</T>
      </Pressable>

      {!prev && !erro && <ActivityIndicator style={{ marginTop: 60 }} color={t.tinta3} />}
      {erro && (
        <View style={[s.cartao, { backgroundColor: t.carta, marginTop: 20 }]}>
          <T peso="bold">Não consegui ir buscar a previsão.</T>
          <T cor={t.tinta2} tamanho={15}>Tenta outra vez daqui a pouco.</T>
          <Pressable onPress={carregar} accessibilityRole="button" style={[s.botao, { backgroundColor: t.marca }]}>
            <T peso="bold" tamanho={15} cor={t.sobreMarca}>Tentar outra vez</T>
          </Pressable>
        </View>
      )}

      {prev && a && v && (
        <>
          {prev.daReserva && (
            <View style={[s.nota, { backgroundColor: t.ver.amarelo.fundo }]}>
              <T tamanho={14} peso="semibold" cor={t.ver.amarelo.palavra}>
                Sem rede. Esta previsão é das {hora(new Date(prev.buscadaEm).getHours(), new Date(prev.buscadaEm).getMinutes())}.
              </T>
            </View>
          )}
          <View style={[s.cartao, { backgroundColor: t.carta, marginTop: 18 }]}>
            <T peso="semibold" tamanho={15} cor={t.tinta2}>{nomeDiaLongo(prev.dias[dia].dia, dia)}</T>
            <View style={s.dial} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
              <Mostrador nota={v.nota} cor={v.cor} largura={Math.min(larguraCartao - 70, 300)} />
              <T peso="extrabold" tamanho={76} altura={80} numeros style={s.notaGrande}>{v.nota != null ? v.nota : '–'}</T>
            </View>
            <View style={s.palavra}>
              <View style={[s.ponto, { backgroundColor: t.ver[v.cor].sol }]} />
              <T peso="bold" tamanho={19}>{palavraDoDia(a, dia)}</T>
            </View>

            {v.perigo && v.perigos && v.perigos.length > 0 && (
              <View style={[s.perigo, { backgroundColor: t.perigoFundo }]}>
                <IconeTriangulo cor={t.perigo} />
                <T tamanho={15} peso="semibold" cor={t.perigo} style={{ flex: 1 }}>
                  Aviso de segurança: {v.perigos.join(', ')}.{(v.avisos || []).includes('pode haver trovoada') ? ' Se ouvires trovões, sai da água e da praia.' : ''}
                </T>
              </View>
            )}

            <Partes a={a} jaPassou={(fim) => dia === 0 && new Date().getHours() >= fim} />

            {mare && (
              <View style={[s.mare, { borderTopColor: t.borda }]}>
                <MareCurva mare={mare} largura={larguraCartao - 40} />
              </View>
            )}
          </View>

          <View style={{ marginTop: 14 }}>
            <Dias dias={prev.dias} avaliacoes={prev.avaliacoes} escolhido={dia} escolher={setDia} />
          </View>

          {!praia.m && (
            <T tamanho={13} cor={t.tinta3} style={{ marginTop: 14 }}>Praia de rio: não há dados da água nem das ondas.</T>
          )}

          <View style={[s.bandeira, { backgroundColor: t.carta }]}>
            <IconeBandeira cor={t.tinta2} />
            <T tamanho={14} cor={t.tinta2} style={{ flex: 1 }}>
              O Praiómetro diz se vale a pena ir, não se o mar está seguro. Na praia, manda a bandeira do nadador-salvador.
            </T>
          </View>
          <Pressable onPress={() => Linking.openURL('https://praiometro.pt/metodologia/')} accessibilityRole="link" style={{ marginTop: 16 }}>
            <T peso="semibold" tamanho={15} cor={t.tinta}>Como é que isto decide?</T>
          </Pressable>
          <T tamanho={12} cor={t.tinta3} style={{ marginTop: 18 }}>
            Previsão da Open-Meteo, com dados marinhos do DWD. Praias do OpenStreetMap e da Agência Portuguesa do Ambiente.
          </T>
        </>
      )}
    </ScrollView>
  );
}

const s = StyleSheet.create({
  chegar: { flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'flex-start', marginTop: 12, height: 40, paddingHorizontal: 14, borderRadius: 20 },
  centro: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  barra: { flexDirection: 'row', justifyContent: 'space-between' },
  circulo: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  cartao: { borderRadius: RAIO.cartao, padding: 20 },
  dial: { alignItems: 'center', marginTop: 10 },
  notaGrande: { position: 'absolute', bottom: -8, textAlign: 'center' },
  palavra: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, marginTop: 14 },
  ponto: { width: 13, height: 13, borderRadius: 7 },
  perigo: { flexDirection: 'row', gap: 10, borderRadius: 16, padding: 14, marginTop: 18 },
  mare: { marginTop: 18, paddingTop: 12, borderTopWidth: StyleSheet.hairlineWidth },
  bandeira: { flexDirection: 'row', gap: 10, alignItems: 'flex-start', borderRadius: RAIO.grupo, padding: 16, marginTop: 18 },
  nota: { borderRadius: 14, padding: 12, marginTop: 16 },
  botao: { alignSelf: 'flex-start', marginTop: 14, paddingHorizontal: 18, height: 44, borderRadius: 22, justifyContent: 'center' },
});
