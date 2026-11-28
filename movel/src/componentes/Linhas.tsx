// As linhas das listas de praias (as tuas praias, perto de ti, regiões, procura).
import { router } from 'expo-router';
import type { ReactNode } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { RAIO, useTema } from '../marca';
import type { Veredicto } from '../previsao';
import { Praia, idDe } from '../praias';
import { palavra } from '../textos';
import { IconeSeguir } from './Icones';
import { Mostrador } from './Mostrador';
import { T } from './Texto';

export function abrirPraia(p: Praia) {
  router.push({ pathname: '/praia/[id]', params: { id: idDe(p) } });
}

export function Grupo({ children }: { children: ReactNode }) {
  const t = useTema();
  return <View style={[s.grupo, { backgroundColor: t.carta }]}>{children}</View>;
}

export function LinhaPraia({ p, v, ultima, sub, carregando }: { p: Praia; v?: Veredicto; ultima?: boolean; sub?: string; carregando?: boolean }) {
  const t = useTema();
  const quando = v ? palavra(v.cor, 0) : carregando ? 'A ver…' : '';
  const sitio = sub ?? [p.c, p.m ? null : 'rio'].filter(Boolean).join(' · ');
  return (
    <Pressable onPress={() => abrirPraia(p)} accessibilityRole="button"
      accessibilityLabel={p.n + (v ? ', ' + palavra(v.cor, 0).toLowerCase() + (v.nota != null ? ', nota ' + v.nota : '') : '')}
      style={({ pressed }) => [s.linha, !ultima && { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: t.borda }, pressed && { opacity: 0.7 }]}>
      {v !== undefined || carregando ? (
        <Mostrador nota={v ? v.nota : null} cor={v ? v.cor : 'vermelho'} n={11} rp={4.2} rs={9.5} largura={44} />
      ) : null}
      <View style={{ flex: 1, minWidth: 0 }}>
        <T peso="semibold" tamanho={16} numberOfLines={1}>{p.n}</T>
        <T tamanho={13} cor={t.tinta2} numberOfLines={1}>{[sitio, quando].filter(Boolean).join(' · ')}</T>
      </View>
      {v && v.nota != null ? <T peso="extrabold" tamanho={24} altura={28} numeros>{v.nota}</T> : <IconeSeguir cor={t.tinta3} />}
    </Pressable>
  );
}

export function Titulo({ children, sub }: { children: string; sub?: string }) {
  const t = useTema();
  return (
    <View style={{ marginTop: 8, marginBottom: 14 }}>
      {sub ? <T peso="semibold" tamanho={14} cor={t.tinta2}>{sub}</T> : null}
      <T peso="extrabold" tamanho={34} altura={40}>{children}</T>
    </View>
  );
}

export function Seccao({ children }: { children: string }) {
  return <T peso="bold" tamanho={18} style={{ marginTop: 26, marginBottom: 10 }}>{children}</T>;
}

const s = StyleSheet.create({
  grupo: { borderRadius: RAIO.grupo, paddingHorizontal: 16 },
  linha: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12, minHeight: 64 },
});
