// O desenho do mapa: a terra de cada região, as fronteiras, a costa, as caixas das ilhas e os pontos das praias.
// Redesenha-se só quando o mapa pára (durante o gesto, a vista desliza por cima com uma transformação), e por
// isso as grossuras e os raios estão em km: o que se quer em píxeis a dividir pela escala.
// Cada ponto é um círculo dentro de UM caminho por cor: mil e tal círculos num só desenho.
import { memo } from 'react';
import Svg, { G, Path, Rect } from 'react-native-svg';
import type { Cor } from '../marca';
import { CAIXAS_ILHAS, Folha, GEO, PONTOS_DA, Ponto, VISTAS } from './geometria';

export type CoresDoMapa = {
  terra: string; terraFora: string; linha: string; caixa: string;
  pontoMar: string; pontoRio: string; sol: Record<Cor, string>;
};

export type Vista = { x: number; y: number; w: number };

const n = (v: number) => (Math.round(v * 1000) / 1000).toString();

function circulos(ps: { x: number; y: number }[], r: number): string {
  if (!ps.length) return '';
  const R = n(r), D = n(2 * r), mD = n(-2 * r);
  let d = '';
  for (const q of ps) d += 'M' + n(q.x - r) + ' ' + n(q.y) + 'a' + R + ' ' + R + ' 0 1 0 ' + D + ' 0a' + R + ' ' + R + ' 0 1 0 ' + mD + ' 0';
  return d;
}

type Props = {
  folha: Folha;
  vista: Vista;
  W: number;
  H: number;
  regiao: string | null;
  nivel: 'pais' | 'regiao';
  corDe: (id: string) => Cor | null;
  versao: number;
  cores: CoresDoMapa;
};

function DesenhoSemMemo({ folha, vista, W, H, regiao, nivel, corDe, cores }: Props) {
  const s = W / vista.w; // píxeis por km
  const px = (v: number) => v / s;
  const h = H / s;
  const regioes = Object.keys(GEO.terra[folha]);

  // Os pontos, agrupados por aspecto. No país: pequenos, mar e rio. Na região: a cor do dia; as de «Hoje não»
  // mais pequenas e apagadas (para as boas sobressaírem) e as ainda sem nota só um ponto neutro.
  const grupos: { chave: string; ps: Ponto[]; r: number; cor: string; op: number }[] = [];
  const mar: Ponto[] = [], rio: Ponto[] = [], semMar: Ponto[] = [], semRio: Ponto[] = [];
  const porCor: Record<Cor, Ponto[]> = { verde: [], amarelo: [], vermelho: [] };
  for (const q of PONTOS_DA[folha]) {
    if (nivel === 'pais') { (q.p.m ? mar : rio).push(q); continue; }
    const c = corDe(q.id);
    if (c) porCor[c].push(q);
    else (q.p.m ? semMar : semRio).push(q);
  }
  if (nivel === 'pais') {
    const r = px(folha === 'acores' ? 1.6 : 1.3);
    grupos.push({ chave: 'mar', ps: mar, r, cor: cores.pontoMar, op: 1 }, { chave: 'rio', ps: rio, r, cor: cores.pontoRio, op: 1 });
  } else {
    grupos.push(
      { chave: 'sem-mar', ps: semMar, r: px(2), cor: cores.pontoMar, op: 0.5 },
      { chave: 'sem-rio', ps: semRio, r: px(2), cor: cores.pontoRio, op: 0.5 },
      { chave: 'vermelho', ps: porCor.vermelho, r: px(3), cor: cores.sol.vermelho, op: 0.85 },
      { chave: 'amarelo', ps: porCor.amarelo, r: px(4.5), cor: cores.sol.amarelo, op: 1 },
      { chave: 'verde', ps: porCor.verde, r: px(4.5), cor: cores.sol.verde, op: 1 },
    );
  }

  return (
    <Svg width={W} height={H} viewBox={`${n(vista.x)} ${n(vista.y)} ${n(vista.w)} ${n(h)}`}>
      {regioes.map((r) => {
        const fill = regiao && regioes.length > 1 && GEO.terra[folha][regiao] && r !== regiao ? cores.terraFora : cores.terra;
        return <Path key={r} d={GEO.terra[folha][r]} fill={fill} stroke={fill} strokeWidth={px(0.9)} strokeLinejoin="round" />;
      })}
      {folha === 'continente' ? <Path d={GEO.bordas} fill="none" stroke={cores.linha} strokeWidth={px(1.1)} strokeLinejoin="round" /> : null}
      <Path d={GEO.contornos[folha]} fill="none" stroke={cores.linha} strokeWidth={px(1.2)} strokeLinejoin="round" />

      {folha === 'continente' && nivel === 'pais'
        ? (['acores', 'madeira'] as const).map((f) => {
          const c = CAIXAS_ILHAS[f], v = VISTAS[f], k = c.w / v[2], hh = v[3] * k;
          const sk = s * k; // píxeis por km dentro da caixa
          const praias = PONTOS_DA[f];
          return (
            <G key={f}>
              <Rect x={c.x - 5} y={c.y - 5} width={c.w + 10} height={hh + 10} rx={px(10)} fill={cores.caixa} stroke={cores.linha} strokeWidth={px(1)} />
              <G transform={`translate(${n(c.x - v[0] * k)} ${n(c.y - v[1] * k)}) scale(${n(k)})`}>
                {Object.keys(GEO.terra[f]).map((r) => (
                  <Path key={r} d={GEO.terra[f][r]} fill={cores.terra} stroke={cores.terra} strokeWidth={0.9 / sk} />
                ))}
                <Path d={GEO.contornos[f]} fill="none" stroke={cores.linha} strokeWidth={1 / sk} />
                {(['mar', 'rio'] as const).map((tipo) => {
                  const d = circulos(praias.filter((q) => (tipo === 'mar') === !!q.p.m), 1.2 / sk);
                  return d ? <Path key={tipo} d={d} fill={tipo === 'mar' ? cores.pontoMar : cores.pontoRio} /> : null;
                })}
              </G>
            </G>
          );
        })
        : null}

      {grupos.map((g) => (g.ps.length ? <Path key={g.chave} d={circulos(g.ps, g.r)} fill={g.cor} fillOpacity={g.op} /> : null))}
    </Svg>
  );
}

// Só se redesenha quando muda alguma coisa que se vê (a versão das notas conta como mudança).
export const Desenho = memo(DesenhoSemMemo, (a, b) =>
  a.folha === b.folha && a.vista === b.vista && a.W === b.W && a.H === b.H && a.regiao === b.regiao &&
  a.nivel === b.nivel && a.versao === b.versao && a.cores === b.cores);
