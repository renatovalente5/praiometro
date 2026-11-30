// O desenho do mapa (scripts/gerar-mapa.py, da CAOP) e as praias projectadas com os mesmos números.
// Três folhas, cada uma com a sua projecção em km: o continente, os Açores e a Madeira. Na vista do país,
// os Açores e a Madeira aparecem em caixas ao lado do continente, como nos mapas do IPMA.
import { PRAIAS, Praia, idDe } from '../praias';

export type Folha = 'continente' | 'acores' | 'madeira';
// x, y, largura e altura, em km da folha
export type Caixa = [number, number, number, number];

type Geo = {
  folhas: Record<Folha, { lon0: number; lat_top: number; lat0: number }>;
  continente: Caixa;
  terra: Record<Folha, Record<string, string>>;
  centros: { continente: [number, number, string][] };
  rotulos: Record<string, [number, number]>;
  bordas: string;
  contornos: Record<Folha, string>;
};

// eslint-disable-next-line @typescript-eslint/no-var-requires
export const GEO: Geo = require('./geometria.json');

const KM_POR_GRAU = 111.32;

export function folhaDe(p: { r: string }): Folha {
  return p.r === 'Açores' ? 'acores' : p.r === 'Madeira' ? 'madeira' : 'continente';
}

export function projetar(f: Folha, la: number, lo: number): { x: number; y: number } {
  const F = GEO.folhas[f];
  return { x: (lo - F.lon0) * KM_POR_GRAU * Math.cos((F.lat0 * Math.PI) / 180), y: (F.lat_top - la) * KM_POR_GRAU };
}

export type Ponto = { p: Praia; id: string; f: Folha; x: number; y: number };

export const PONTOS: Ponto[] = PRAIAS.map((p) => {
  const f = folhaDe(p);
  const { x, y } = projetar(f, p.la, p.lo);
  return { p, id: idDe(p), f, x, y };
});

export const PONTOS_DA: Record<Folha, Ponto[]> = {
  continente: PONTOS.filter((q) => q.f === 'continente'),
  acores: PONTOS.filter((q) => q.f === 'acores'),
  madeira: PONTOS.filter((q) => q.f === 'madeira'),
};

export function caixaDe(ps: { x: number; y: number }[], folga: number): Caixa {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const q of ps) {
    if (q.x < x0) x0 = q.x;
    if (q.x > x1) x1 = q.x;
    if (q.y < y0) y0 = q.y;
    if (q.y > y1) y1 = q.y;
  }
  return [x0 - folga, y0 - folga, x1 - x0 + 2 * folga, y1 - y0 + 2 * folga];
}

// As caixas das ilhas ao lado do continente, em km da folha do continente: os Açores em cima, a Madeira
// em baixo, no mar a oeste (longe da costa e do cabo da Roca).
export const CAIXAS_ILHAS: Record<'acores' | 'madeira', { x: number; y: number; w: number }> = {
  acores: { x: -120, y: 30, w: 140 },
  madeira: { x: -120, y: 445, w: 140 },
};

// As vistas de cada folha: as ilhas pela caixa das praias (a Madeira traria as Selvagens, 300 km a sul).
export const VISTAS: Record<Folha, Caixa> = {
  continente: GEO.continente,
  acores: caixaDe(PONTOS_DA.acores, 14),
  madeira: caixaDe(PONTOS_DA.madeira, 14),
};

// A vista do país: o continente e, a oeste, as duas caixas.
export const PAIS: Caixa = [-127, GEO.continente[1], GEO.continente[0] + GEO.continente[2] + 127, GEO.continente[3]];

// A caixa de cada região, pelas praias dela.
export const CAIXA_DA_REGIAO: Record<string, Caixa> = {};
for (const r of new Set(PRAIAS.map((p) => p.r))) {
  CAIXA_DA_REGIAO[r] = caixaDe(PONTOS.filter((q) => q.p.r === r), 12);
}

// Os três grupos dos Açores, pela posição na folha (km a leste do meridiano de 31,35° O).
export const GRUPOS_ACORES: { nome: string; tem: (x: number) => boolean }[] = [
  { nome: 'Grupo Oriental', tem: (x) => x > 360 },
  { nome: 'Grupo Central', tem: (x) => x > 120 && x <= 360 },
  { nome: 'Grupo Ocidental', tem: (x) => x <= 120 },
];

// A região do concelho mais perto de um ponto do continente (para tocar numa região, na vista do país).
export function regiaoPerto(x: number, y: number): string | null {
  let melhor: string | null = null, d = Infinity;
  for (const [cx, cy, r] of GEO.centros.continente) {
    const e = (cx - x) ** 2 + (cy - y) ** 2;
    if (e < d) { d = e; melhor = r; }
  }
  return d < 40 * 40 ? melhor : null;
}
