// A maré do dia: a curva e as horas da preia-mar e da baixa-mar, sem metros (o zero desta fonte
// não é o das tabelas portuguesas). A faixa clara é a janela da manhã e da tarde.
import Svg, { Circle, Path, Rect, Text as SvgText } from 'react-native-svg';
import { LETRA, useTema } from '../marca';
import { M } from '../modelo';
import { Mare, hora } from '../textos';

const A = 78, PAD = 14;

export function MareCurva({ mare, largura }: { mare: Mare; largura: number }) {
  const t = useTema();
  const L = Math.max(240, largura);
  const ponto = (h: number, v: number) => {
    const x = PAD + (h / 23) * (L - 2 * PAD);
    const f = mare.max > mare.min ? (v - mare.min) / (mare.max - mare.min) : 0.5;
    return [x, A - 22 - f * (A - 48)];
  };
  const pts = mare.linha.map((p) => ponto(p.h, p.v));
  const linha = pts.map((p, i) => (i ? 'L' : 'M') + p[0].toFixed(1) + ' ' + p[1].toFixed(1)).join(' ');
  const chao = A - 18;
  const area = linha + ' L' + pts[pts.length - 1][0].toFixed(1) + ' ' + chao + ' L' + pts[0][0].toFixed(1) + ' ' + chao + ' Z';
  const ps = M.PARTES || [{ ini: 9, fim: 13 }, { ini: 15, fim: 19 }];
  const xIni = ponto(ps[0].ini, 0)[0], xFim = ponto(ps[ps.length - 1].fim, 0)[0];
  return (
    <Svg width={L} height={A} viewBox={`0 0 ${L} ${A}`}
      accessibilityLabel={'Maré: ' + mare.marcas.map((m) => (m.tipo === 'preia' ? 'preia-mar' : 'baixa-mar') + ' às ' + hora(m.h, m.min)).join(', ')}>
      <Rect x={xIni} y={0} width={xFim - xIni} height={chao} fill={t.tinta} opacity={0.06} />
      <Path d={area} fill={t.marca} opacity={0.16} />
      <Path d={linha} stroke={t.marca} strokeWidth={2} fill="none" strokeLinejoin="round" strokeLinecap="round" />
      {mare.marcas.map((m, i) => {
        const p = ponto(m.h + m.min / 60, m.v);
        const ancora = p[0] < L * 0.25 ? 'start' : p[0] > L * 0.75 ? 'end' : 'middle';
        const y = m.tipo === 'preia' ? p[1] - 8 : chao + 13;
        return [
          <Circle key={'c' + i} cx={p[0]} cy={p[1]} r={3} fill={t.marca} />,
          <SvgText key={'t' + i} x={p[0]} y={y} fontSize={11} fontFamily={LETRA.bold} fill={t.tinta} textAnchor={ancora}>{hora(m.h, m.min)}</SvgText>,
        ];
      })}
    </Svg>
  );
}
