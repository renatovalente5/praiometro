// As praias do site (data/praias.json, mais de 1300), a mesma procura e a mesma chave dos favoritos.
export type Praia = {
  n: string;      // nome
  la: number;     // latitude
  lo: number;     // longitude
  r: string;      // região
  c?: string;     // concelho
  m?: number;     // 1 = a grelha marinha descreve esta água (mar); sem m = água doce
  a?: string;     // nomes oficiais que o cartão não mostra, separados por « · »
  b?: string;     // campo de procura (derivado)
  bl?: number;    // comprimento do nome normalizado (desempate)
  al?: string | null; // o nome oficial que fez o encontro
  j?: string[];   // as que se juntaram a esta (pela chave): o favorito delas passa para esta
};

// Tem de fazer EXACTAMENTE a mesma limpeza que o app.js do site.
export function normalizar(s: string): string {
  return String(s).normalize('NFD').replace(/[̀-ͯ]/g, '')
    .toLowerCase().replace(/[^a-z0-9 ]/g, ' ');
}

// eslint-disable-next-line @typescript-eslint/no-var-requires
export const PRAIAS: Praia[] = require('../../data/praias.json');
for (const p of PRAIAS) {
  if (p.b == null) p.b = normalizar(p.n + (p.a ? ' ' + p.a : ''));
  if (p.bl == null) p.bl = normalizar(p.n).length;
}

// A chave é a coordenada com 4 casas, nunca o nome: há 50 nomes repetidos.
export function idDe(p: { la: number; lo: number }): string {
  return Number(p.la).toFixed(4) + ',' + Number(p.lo).toFixed(4);
}

const PORID = new Map(PRAIAS.map((p) => [idDe(p), p]));
// A que se juntou a outra (campo j, desde 30 nov 2026) chega à que fica — nunca por cima de uma que exista.
for (const p of PRAIAS) for (const k of p.j ?? []) if (!PORID.has(k)) PORID.set(k, p);
export function praiaPorId(id: string): Praia | undefined {
  return PORID.get(id);
}

export function distancia(a: number, b: number, c: number, d: number): number {
  const R = 6371, p = Math.PI / 180;
  const dl = (c - a) * p, dn = (d - b) * p;
  const x = Math.sin(dl / 2) ** 2 + Math.cos(a * p) * Math.cos(c * p) * Math.sin(dn / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(x));
}

export function procurar(q: string): Praia[] {
  const n = normalizar(q).trim();
  if (n.length < 2) return [];
  const termos = n.split(/\s+/);
  const res: { p: Praia; s: number }[] = [];
  for (const p of PRAIAS) {
    const alvo = p.b as string;
    let pontos = 0, falhou = false;
    p.al = null;
    for (const t of termos) {
      const k = alvo.indexOf(t);
      if (k === -1) { falhou = true; break; }
      pontos += k === 0 ? 100 : (alvo[k - 1] === ' ' ? 60 : 20);
      pontos -= Math.min(k, 30) * 0.3;
    }
    if (falhou) continue;
    if (p.a) {
      const soNome = normalizar(p.n);
      for (const t of termos) {
        if (soNome.indexOf(t) !== -1) continue;
        for (const outro of p.a.split(' · ')) {
          if (normalizar(outro).indexOf(t) !== -1) { p.al = outro; break; }
        }
        if (p.al) break;
      }
    }
    if (p.m) pontos += 12;
    pontos -= (p.bl as number) * 0.08;
    res.push({ p, s: pontos });
  }
  res.sort((a, b) => b.s - a.s);
  return res.slice(0, 8).map((x) => x.p);
}

export function maisPerto(la: number, lo: number, quantas: number): Praia[] {
  return PRAIAS.map((p) => ({ p, d: distancia(la, lo, p.la, p.lo) }))
    .sort((a, b) => a.d - b.d).slice(0, quantas).map((x) => x.p);
}

// As regiões, de norte para sul e depois as ilhas (as mesmas das páginas /praias/).
export const REGIOES = ['Norte', 'Centro', 'Lisboa e Setúbal', 'Alentejo', 'Algarve', 'Açores', 'Madeira'];
export function praiasDaRegiao(r: string): Praia[] {
  return PRAIAS.filter((p) => p.r === r).sort((a, b) => b.la - a.la);
}

// Para quem abre a app pela primeira vez: as cinco do site, de norte para sul.
export const ATALHOS = ['41.1765,-8.6936', '40.6361,-8.7489', '39.5971,-9.0749', '38.6793,-9.3361', '37.1157,-8.5362'];

export function curto(n: string): string {
  return n.replace(/^Praia (Fluvial )?(da |de |do |dos |das )?/, '').replace(/^Prainha d[ao] /, '');
}
