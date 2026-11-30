// Os desenhos da app: os do site (veredicto e factores) e os da navegação.
import Svg, { Circle, Path } from 'react-native-svg';
import type { Cor } from '../marca';

type P = { cor: string; tamanho?: number };

export function IconeVeredicto({ v, cor, tamanho = 40, fundo }: { v: Cor; cor: string; tamanho?: number; fundo: string }) {
  if (v === 'verde') {
    return (
      <Svg width={tamanho} height={tamanho} viewBox="0 0 48 48">
        <Circle cx={24} cy={24} r={9} fill={cor} />
        <Path d="M24 5v5M24 38v5M5 24h5M38 24h5M10.6 10.6l3.5 3.5M33.9 33.9l3.5 3.5M10.6 37.4l3.5-3.5M33.9 14.1l3.5-3.5"
          stroke={cor} strokeWidth={3.4} strokeLinecap="round" />
      </Svg>
    );
  }
  if (v === 'amarelo') {
    return (
      <Svg width={tamanho} height={tamanho} viewBox="0 0 48 48">
        <Circle cx={18} cy={18} r={7} fill={cor} />
        <Path d="M18 4.5v4M4.5 18h4M8.5 8.5l2.8 2.8" stroke={cor} strokeWidth={3.2} strokeLinecap="round" />
        <Path d="M35 40H17a8 8 0 0 1 0-16 10 10 0 0 1 19.3-2.4A7.5 7.5 0 0 1 35 40Z" fill={fundo}
          stroke={cor} strokeWidth={3.4} strokeLinejoin="round" />
      </Svg>
    );
  }
  return (
    <Svg width={tamanho} height={tamanho} viewBox="0 0 48 48">
      <Path d="M34 29H15a8 8 0 0 1 0-16 10 10 0 0 1 19.3-2.4A7.5 7.5 0 0 1 34 29Z" fill="none"
        stroke={cor} strokeWidth={3.4} strokeLinejoin="round" />
      <Path d="M16 35l-2 6M25 35l-2 6M34 35l-2 6" stroke={cor} strokeWidth={3.4} strokeLinecap="round" />
    </Svg>
  );
}

const FACTOR: Record<string, string> = {
  ceu: 'M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M5.3 18.7l1.4-1.4M17.3 6.7l1.4-1.4',
  vento: 'M3 8h10.5a3 3 0 1 0-3-3M3 16h13.5a3 3 0 1 1-3 3M3 12h7',
  ar: 'M10 13.6V5a2 2 0 1 1 4 0v8.6a4.4 4.4 0 1 1-4 0Z',
  agua: 'M3 15c2 0 2-1.6 4-1.6s2 1.6 4 1.6 2-1.6 4-1.6 2 1.6 4 1.6M3 19.5c2 0 2-1.6 4-1.6s2 1.6 4 1.6 2-1.6 4-1.6 2 1.6 4 1.6M12 3c2.3 3.1 3.7 5.1 3.7 6.8a3.7 3.7 0 0 1-7.4 0C8.3 8.1 9.7 6.1 12 3Z',
  chuva: 'M17 14.5H8a4.4 4.4 0 0 1 0-8.8 5.5 5.5 0 0 1 10.6-1.3A4.1 4.1 0 0 1 17 14.5ZM9 18.5l-1 3M14 18.5l-1 3',
};
export function IconeFactor({ id, cor, tamanho = 22 }: { id: string } & P) {
  return (
    <Svg width={tamanho} height={tamanho} viewBox="0 0 24 24" fill="none">
      {id === 'ceu' && <Circle cx={12} cy={12} r={4.2} stroke={cor} strokeWidth={2} />}
      <Path d={FACTOR[id] || ''} stroke={cor} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  );
}

const linha = (d: string, cor: string, tamanho: number, sw = 2.2) => (
  <Svg width={tamanho} height={tamanho} viewBox="0 0 24 24" fill="none">
    <Path d={d} stroke={cor} strokeWidth={sw} strokeLinecap="round" strokeLinejoin="round" />
  </Svg>
);

// Hoje: o sol por cima da linha do mar (o símbolo, simplificado)
export const IconeHoje = ({ cor, tamanho = 24 }: P) => (
  <Svg width={tamanho} height={tamanho} viewBox="0 0 24 24" fill="none">
    <Circle cx={12} cy={10} r={4} stroke={cor} strokeWidth={2.2} />
    <Path d="M3 18c2.2 0 2.2-1.6 4.5-1.6S9.8 18 12 18s2.2-1.6 4.5-1.6S18.8 18 21 18" stroke={cor} strokeWidth={2.2} strokeLinecap="round" />
  </Svg>
);
export const IconeMapa = ({ cor, tamanho = 24 }: P) => linha('M9 4 3.5 6v14L9 18l6 2 5.5-2V4L15 6 9 4ZM9 4v14M15 6v14', cor, tamanho);
export const IconeLupa = ({ cor, tamanho = 24 }: P) => (
  <Svg width={tamanho} height={tamanho} viewBox="0 0 24 24" fill="none">
    <Circle cx={11} cy={11} r={6.5} stroke={cor} strokeWidth={2.2} />
    <Path d="m20 20-4-4" stroke={cor} strokeWidth={2.2} strokeLinecap="round" />
  </Svg>
);
export const IconeVoltar = ({ cor, tamanho = 22 }: P) => linha('M15 5l-7 7 7 7', cor, tamanho, 2.4);
export const IconeSeta = ({ cor, tamanho = 18 }: P) => linha('M6 9l6 6 6-6', cor, tamanho, 2.4);
export const IconeSeguir = ({ cor, tamanho = 18 }: P) => linha('M9 6l6 6-6 6', cor, tamanho, 2.4);
// «Perto de mim»: a seta de navegação
export const IconePerto = ({ cor, tamanho = 20 }: P) => linha('M3.5 11 20.5 3.5 13 20.5l-1.8-7.7z', cor, tamanho, 2.1);
export const IconeAlfinete = ({ cor, tamanho = 22 }: P) => (
  <Svg width={tamanho} height={tamanho} viewBox="0 0 24 24" fill="none">
    <Path d="M12 21s7-6.2 7-11a7 7 0 1 0-14 0c0 4.8 7 11 7 11Z" stroke={cor} strokeWidth={2} strokeLinejoin="round" />
    <Circle cx={12} cy={10} r={2.5} stroke={cor} strokeWidth={2} />
  </Svg>
);
export const IconeBandeira = ({ cor, tamanho = 20 }: P) => linha('M5 21V4M5 4h11l-2 4 2 4H5', cor, tamanho, 2);
export const IconeTriangulo = ({ cor, tamanho = 20 }: P) => linha('M12 3.5 22 20H2ZM12 10v4M12 17.2v.1', cor, tamanho, 2);
export function IconeEstrela({ cor, cheia, tamanho = 24 }: P & { cheia: boolean }) {
  return (
    <Svg width={tamanho} height={tamanho} viewBox="0 0 24 24" fill={cheia ? cor : 'none'}>
      <Path d="M12 3.6l2.6 5.3 5.8.8-4.2 4.1 1 5.8-5.2-2.7-5.2 2.7 1-5.8-4.2-4.1 5.8-.8Z" stroke={cor} strokeWidth={1.9} strokeLinejoin="round" />
    </Svg>
  );
}
