// PROCURAR: a mesma procura do site (os nomes oficiais da APA também encontram a praia).
import { useFocusEffect } from 'expo-router';
import { ComponentRef, useCallback, useMemo, useRef, useState } from 'react';
import { ScrollView, StyleSheet, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { IconeLupa } from '../../src/componentes/Icones';
import { Grupo, LinhaPraia, Titulo } from '../../src/componentes/Linhas';
import { T } from '../../src/componentes/Texto';
import { LETRA, useTema } from '../../src/marca';
import { idDe, procurar } from '../../src/praias';

export default function Procurar() {
  const t = useTema();
  const topo = useSafeAreaInsets().top;
  const [q, setQ] = useState('');
  const caixa = useRef<ComponentRef<typeof TextInput>>(null);
  useFocusEffect(useCallback(() => { const id = setTimeout(() => caixa.current?.focus(), 250); return () => clearTimeout(id); }, []));
  const res = useMemo(() => procurar(q), [q]);
  return (
    <ScrollView style={{ backgroundColor: t.fundo }} keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag"
      contentContainerStyle={{ paddingTop: topo + 8, paddingHorizontal: 20, paddingBottom: 130 }}>
      <Titulo>Procurar</Titulo>
      <View style={[s.caixa, { backgroundColor: t.carta, borderColor: t.borda }]}>
        <IconeLupa cor={t.tinta3} tamanho={20} />
        <TextInput ref={caixa} value={q} onChangeText={setQ} placeholder="Nome da praia ou da terra" placeholderTextColor={t.tinta3}
          autoCorrect={false} autoCapitalize="none" returnKeyType="search" clearButtonMode="while-editing"
          accessibilityLabel="Procurar praia" style={[s.input, { color: t.tinta }]} />
      </View>
      {q.trim().length >= 2 && !res.length ? (
        <T cor={t.tinta2} style={{ marginTop: 18 }}>Não encontrei nenhuma praia com esse nome.</T>
      ) : null}
      {res.length > 0 && (
        <View style={{ marginTop: 16 }}>
          <Grupo>
            {res.map((p, i) => (
              <LinhaPraia key={idDe(p)} p={p} ultima={i === res.length - 1}
                sub={[p.al ? '«' + p.al + '»' : null, p.c, p.m ? null : 'rio'].filter(Boolean).join(' · ')} />
            ))}
          </Grupo>
        </View>
      )}
    </ScrollView>
  );
}

const s = StyleSheet.create({
  caixa: { flexDirection: 'row', alignItems: 'center', gap: 10, height: 54, borderRadius: 27, paddingHorizontal: 18, borderWidth: StyleSheet.hairlineWidth },
  input: { flex: 1, fontFamily: LETRA.medium, fontSize: 17, height: 54 },
});
