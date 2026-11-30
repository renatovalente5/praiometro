// HOJE: o melhor perto de ti (quando a pessoa der a localização) e as tuas praias.
// Abre sempre com uma resposta, sem perguntas: sem praias guardadas, mostra cinco conhecidas.
import * as Location from 'expo-location';
import { useCallback, useEffect, useState } from 'react';
import { Linking, Pressable, RefreshControl, ScrollView, StyleSheet, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { IconeAlfinete } from '../../src/componentes/Icones';
import { Grupo, LinhaPraia, Seccao, Titulo, abrirPraia } from '../../src/componentes/Linhas';
import { Mostrador } from '../../src/componentes/Mostrador';
import { T } from '../../src/componentes/Texto';
import { useFavoritos } from '../../src/favoritos';
import { RAIO, useTema } from '../../src/marca';
import { Veredicto, hojeDe } from '../../src/previsao';
import { ATALHOS, Praia, distancia, idDe, maisPerto, praiaPorId } from '../../src/praias';
import { palavra } from '../../src/textos';

function km(a: { la: number; lo: number }, p: Praia) {
  const d = distancia(a.la, a.lo, p.la, p.lo);
  return d < 1 ? 'a menos de 1 km' : Math.round(d) + ' km';
}

function hojePorExtenso() {
  const s = new Date().toLocaleDateString('pt-PT', { weekday: 'long', day: 'numeric', month: 'long' });
  return s.charAt(0).toUpperCase() + s.slice(1);
}

type Perto = { praias: Praia[]; aqui: { la: number; lo: number } };

export default function Hoje() {
  const t = useTema();
  const topo = useSafeAreaInsets().top;
  const { width } = useWindowDimensions();
  const { praias: favoritas } = useFavoritos();
  const [ver, setVer] = useState<Map<string, Veredicto>>(new Map());
  const [aCarregar, setACarregar] = useState(false);
  const [perm, setPerm] = useState<'?' | 'sim' | 'nao'>('?');
  const [perto, setPerto] = useState<Perto | null>(null);
  const [aProcurar, setAProcurar] = useState(false);

  const inicio = favoritas.length ? favoritas : (ATALHOS.map(praiaPorId).filter(Boolean) as Praia[]);

  const carregar = useCallback(async (lista: Praia[]) => {
    if (!lista.length) return;
    setACarregar(true);
    try {
      const novo = await hojeDe(lista);
      setVer((antes) => new Map([...antes, ...novo]));
    } catch {
      /* sem rede: as linhas ficam sem nota, e o resto da app funciona */
    } finally {
      setACarregar(false);
    }
  }, []);

  const procurarPerto = useCallback(async (pedir: boolean) => {
    try {
      let st = await Location.getForegroundPermissionsAsync();
      if (st.status !== 'granted' && pedir) st = await Location.requestForegroundPermissionsAsync();
      if (st.status !== 'granted') { setPerm(st.canAskAgain === false || pedir ? 'nao' : '?'); return; }
      setPerm('sim');
      setAProcurar(true);
      const pos = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
      const aqui = { la: pos.coords.latitude, lo: pos.coords.longitude };
      const praias = maisPerto(aqui.la, aqui.lo, 12);
      setPerto({ praias, aqui });
      await carregar(praias);
    } catch {
      /* sem localização: fica o botão */
    } finally {
      setAProcurar(false);
    }
  }, [carregar]);

  useEffect(() => { procurarPerto(false); }, [procurarPerto]);
  const chave = inicio.map(idDe).join('|');
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { carregar(inicio); }, [chave]);

  const melhores = perto
    ? perto.praias.filter((p) => ver.get(idDe(p))?.nota != null)
      .sort((a, b) => (ver.get(idDe(b))!.nota as number) - (ver.get(idDe(a))!.nota as number))
    : [];
  const melhor = melhores[0];
  const vm = melhor ? ver.get(idDe(melhor)) : undefined;

  return (
    <ScrollView style={{ backgroundColor: t.fundo }} contentContainerStyle={{ paddingTop: topo + 8, paddingHorizontal: 20, paddingBottom: 130 }}
      refreshControl={<RefreshControl refreshing={false} onRefresh={() => { carregar(inicio); if (perm === 'sim') procurarPerto(false); }} tintColor={t.tinta3} />}>
      <Titulo sub={hojePorExtenso()}>Hoje</Titulo>

      {melhor && vm ? (
        <Pressable onPress={() => abrirPraia(melhor)} accessibilityRole="button"
          accessibilityLabel={'O melhor perto de ti: ' + melhor.n + ', ' + palavra(vm.cor, 0).toLowerCase() + ', nota ' + vm.nota}
          style={({ pressed }) => [s.heroi, { backgroundColor: t.escuro ? t.carta2 : '#0B3954' }, pressed && { opacity: 0.92 }]}>
          <T peso="semibold" tamanho={14} cor="rgba(255,255,255,0.8)">O melhor perto de ti</T>
          <View style={s.dial}>
            <Mostrador nota={vm.nota} cor={vm.cor} n={21} rp={2.4} rs={6.4} largura={Math.min(width - 120, 260)} on="#FFFFFF" off="rgba(255,255,255,0.22)" />
            <T peso="extrabold" tamanho={56} altura={60} numeros cor="#FFFFFF" style={s.nota}>{vm.nota}</T>
          </View>
          <T peso="bold" tamanho={18} cor={t.ver[vm.cor].sol} style={{ textAlign: 'center', marginTop: 6 }}>{palavra(vm.cor, 0)}</T>
          <T tamanho={15} cor="rgba(255,255,255,0.9)" style={{ textAlign: 'center' }}>
            {melhor.n} · {km(perto!.aqui, melhor)}
          </T>
        </Pressable>
      ) : perm !== 'sim' ? (
        <View style={[s.pedir, { backgroundColor: t.carta }]}>
          <View style={[s.alfinete, { backgroundColor: t.carta2 }]}><IconeAlfinete cor={t.marca} /></View>
          <View style={{ flex: 1 }}>
            <T peso="bold" tamanho={17}>As melhores perto de ti</T>
            <T tamanho={14} cor={t.tinta2}>{perm === 'nao' ? 'Dá acesso à localização nas Definições.' : 'A localização não sai do telemóvel.'}</T>
          </View>
          <Pressable onPress={() => (perm === 'nao' ? Linking.openSettings() : procurarPerto(true))} accessibilityRole="button"
            style={({ pressed }) => [s.botao, { backgroundColor: t.marca }, pressed && { opacity: 0.85 }]}>
            <T peso="bold" tamanho={15} cor={t.sobreMarca}>{perm === 'nao' ? 'Abrir' : 'Ver'}</T>
          </Pressable>
        </View>
      ) : aProcurar ? (
        <View style={[s.pedir, { backgroundColor: t.carta }]}><T cor={t.tinta2}>A ver as praias perto de ti…</T></View>
      ) : null}

      {melhores.length > 1 && (
        <>
          <Seccao>Perto de ti</Seccao>
          <Grupo>
            {melhores.slice(1, 5).map((p, i, arr) => (
              <LinhaPraia key={idDe(p)} p={p} v={ver.get(idDe(p))} ultima={i === arr.length - 1}
                sub={km(perto!.aqui, p)} />
            ))}
          </Grupo>
        </>
      )}

      <Seccao>{favoritas.length ? 'As tuas praias' : 'Para começar'}</Seccao>
      <Grupo>
        {inicio.map((p, i) => (
          <LinhaPraia key={idDe(p)} p={p} v={ver.get(idDe(p))} carregando={aCarregar && !ver.get(idDe(p))} ultima={i === inicio.length - 1} />
        ))}
      </Grupo>

      {/* A política de privacidade tem de se alcançar de dentro da app (regra 5.1.1 da Apple). */}
      <Pressable onPress={() => Linking.openURL('https://praiometro.pt/privacidade')} accessibilityRole="link" hitSlop={10}
        style={({ pressed }) => [s.rodape, pressed && { opacity: 0.6 }]}>
        <T tamanho={13} cor={t.tinta3}>Privacidade</T>
      </Pressable>
    </ScrollView>
  );
}

const s = StyleSheet.create({
  heroi: { borderRadius: RAIO.cartao, paddingHorizontal: 18, paddingTop: 16, paddingBottom: 20 },
  dial: { alignItems: 'center', marginTop: 10 },
  nota: { position: 'absolute', bottom: -6, textAlign: 'center' },
  pedir: { flexDirection: 'row', alignItems: 'center', gap: 12, borderRadius: RAIO.grupo, padding: 16 },
  alfinete: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  botao: { paddingHorizontal: 18, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
  rodape: { alignSelf: 'center', marginTop: 28, paddingVertical: 6 },
});
