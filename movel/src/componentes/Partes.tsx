// A manhã e a tarde: sempre dois blocos, com uma fenda real entre eles. Cada um abre os seus
// números (só um aberto de cada vez). Igual ao cartão do site.
import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { RAIO, useTema } from '../marca';
import type { Avaliacao } from '../previsao';
import { numerosDaParte, palavra, temNumeros } from '../textos';
import { IconeFactor, IconeSeta, IconeTriangulo, IconeVeredicto } from './Icones';
import { T } from './Texto';

export function Partes({ a, jaPassou }: { a: Avaliacao; jaPassou: (fim: number) => boolean }) {
  const t = useTema();
  const [aberta, setAberta] = useState<string | null>(null);
  const partes = a && a.partes;
  if (!partes || partes.length !== 2 || !partes[0].v || !partes[1].v) {
    return <T cor={t.tinta2} style={{ marginTop: 16 }}>Não há previsão para este dia.</T>;
  }
  return (
    <View style={{ gap: 10, marginTop: 20 }}>
      {/* eslint-disable-next-line @typescript-eslint/no-explicit-any */}
      {partes.map((p: any) => {
        const v = p.v;
        const semNota = v.nota == null;
        const semDados = semNota && !(v.vetos && v.vetos.length);
        const cor = v.cor as 'verde' | 'amarelo' | 'vermelho';
        const tom = semDados ? { palavra: t.tinta3, fundo: t.carta2, icone: t.tinta3, sol: t.tinta3 } : t.ver[cor];
        const pal = semDados ? 'Sem previsão' : palavra(cor, 1);
        const passou = jaPassou(p.fim);
        const abrivel = temNumeros(p);
        const aberto = aberta === p.id;
        const lido = p.nome + ': ' + (semDados ? 'não há previsão' : pal.toLowerCase() + (semNota ? ', ' + v.vetos[0] : ', nota ' + v.nota + ' em 100')) + (passou ? ', já passou' : '');
        return (
          <View key={p.id} style={[s.bloco, { backgroundColor: tom.fundo }]}>
            <Pressable
              disabled={!abrivel}
              onPress={() => setAberta(aberto ? null : p.id)}
              accessibilityRole={abrivel ? 'button' : undefined}
              accessibilityLabel={lido}
              accessibilityState={abrivel ? { expanded: aberto } : undefined}
              style={({ pressed }) => [s.cabeca, pressed && { opacity: 0.85 }]}
            >
              {!semDados && <IconeVeredicto v={cor} cor={tom.icone} fundo={tom.fundo} tamanho={40} />}
              <View style={{ flex: 1, minWidth: 0 }}>
                <T peso="semibold" tamanho={15} cor={passou ? t.tinta3 : t.tinta2}>{p.nome}{passou ? ' · já passou' : ''}</T>
                <T peso="extrabold" tamanho={18} cor={tom.palavra}>{pal}</T>
                {semNota && !semDados && <T tamanho={14} cor={t.tinta2}>{v.vetos[0]}</T>}
              </View>
              {!semNota && <T peso="extrabold" tamanho={34} altura={38} numeros cor={passou ? t.tinta3 : t.tinta}>{v.nota}</T>}
              {abrivel && (
                <View style={{ transform: [{ rotate: aberto ? '180deg' : '0deg' }] }}>
                  <IconeSeta cor={t.tinta2} />
                </View>
              )}
            </Pressable>
            {aberto && (
              <View style={s.numeros}>
                {numerosDaParte(p, a).map((l) => (
                  <View key={l.id} style={[s.linha, { borderTopColor: t.escuro ? 'rgba(255,255,255,0.12)' : 'rgba(11,57,84,0.10)' }]}>
                    <IconeFactor id={l.id} cor={t.tinta2} />
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                        <T peso="bold" tamanho={15}>{l.nome}</T>
                        {l.fraco && <IconeTriangulo cor={t.ver.amarelo.palavra} tamanho={15} />}
                      </View>
                      <T tamanho={14} cor={t.tinta2}>{l.texto}{l.extra ? ' · ' + l.extra : ''}</T>
                    </View>
                    <T peso="extrabold" tamanho={16} numeros>{l.valor}</T>
                  </View>
                ))}
              </View>
            )}
          </View>
        );
      })}
    </View>
  );
}

const s = StyleSheet.create({
  bloco: { borderRadius: RAIO.grupo, overflow: 'hidden' },
  cabeca: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 76, paddingHorizontal: 16, paddingVertical: 12 },
  numeros: { paddingHorizontal: 16, paddingBottom: 14 },
  linha: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 9, borderTopWidth: StyleSheet.hairlineWidth },
});
