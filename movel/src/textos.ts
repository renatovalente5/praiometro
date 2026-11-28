// As palavras do Praiómetro: as mesmas do site (app.js), para a app e o site dizerem o mesmo.
import { M } from './modelo';
import type { Avaliacao } from './previsao';
import type { Cor } from './marca';

export const PALAVRAS: Record<Cor, { hoje: string; outro: string }> = {
  verde: { hoje: 'Dia de praia', outro: 'Dia de praia' },
  amarelo: { hoje: 'Assim-assim', outro: 'Assim-assim' },
  vermelho: { hoje: 'Hoje não', outro: 'Não vale a pena' },
};
export const palavra = (cor: Cor, i: number) => PALAVRAS[cor][i === 0 ? 'hoje' : 'outro'];

export function nomeDiaLongo(iso: string, i: number): string {
  if (i === 0) return 'Hoje';
  if (i === 1) return 'Amanhã';
  const t = new Date(iso + 'T12:00:00').toLocaleDateString('pt-PT', { weekday: 'long' }).split('-')[0];
  return t.charAt(0).toUpperCase() + t.slice(1);
}

export function nomeDiaCurto(iso: string, i: number): string {
  if (i === 0) return 'Hoje';
  const t = new Date(iso + 'T12:00:00').toLocaleDateString('pt-PT', { weekday: 'short' }).replace('.', '');
  return t.charAt(0).toUpperCase() + t.slice(1, 3);
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function haDados(partes: any[]) {
  return !!(partes && partes.length === 2 && partes[0].v && partes[1].v);
}
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function coresDiferem(partes: any[]) {
  if (!haDados(partes)) return false;
  const a = partes[0].v, b = partes[1].v;
  if (a.nota == null || b.nota == null) return true;
  return a.cor !== b.cor;
}

// «Melhor de manhã» / «Melhor de tarde» só quando as duas partes têm cores diferentes.
export function palavraDoDia(a: Avaliacao | undefined, i: number): string {
  if (!a || !a.v) return 'Sem previsão';
  const p = a.partes;
  if (coresDiferem(p) && p[0].v && p[1].v && p[0].v.nota != null && p[1].v.nota != null) {
    return p[0].v.nota > p[1].v.nota ? 'Melhor de manhã' : 'Melhor de tarde';
  }
  return palavra(a.v.cor, i);
}

export function num(v: number | null | undefined, casas = 0): string {
  if (v == null) return '—';
  return v.toFixed(casas).replace('.', ',');
}

// ------------------------------------------------------- os números de cada parte
const ORDEM = ['ceu', 'ar', 'vento', 'agua', 'chuva'];
const FRACO_RACIO = 0.40;
const FRACO_MM = 0.5;
const VETO_FACTOR: Record<string, string> = {
  'chuva quase certa': 'chuva', 'chuva a sério': 'chuva',
  'vento demasiado forte': 'vento', 'rajadas perigosas': 'vento',
  'frio a mais': 'ar', 'mar muito cavado': 'agua',
};

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function valorDoFactor(id: string, f: any, dp: any): string {
  if (!f || f.valor == null) return '';
  switch (id) {
    case 'ceu': return (100 - Math.round(f.valor)) + '%';
    case 'vento': return Math.round(f.valor) + ' km/h';
    case 'ar': return Math.round(dp && dp.arReal != null ? dp.arReal : f.valor) + ' °C';
    case 'agua': return num(f.valor, 1) + ' °C';
    case 'chuva': return Math.round(f.valor) + '%';
  }
  return '';
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function extraDoFactor(f: any, dp: any): string {
  if (!dp) return '';
  if (f.id === 'vento' && dp.rajada) return 'rajadas até ' + Math.round(dp.rajada) + ' km/h';
  if (f.id === 'agua' && dp.ondas != null) return M.palavrasOndas(dp.ondas).toLowerCase() + ' (' + num(dp.ondas, 1) + ' m)';
  if (f.id === 'chuva' && dp.mm) return num(dp.mm, 1) + ' mm ao todo';
  return '';
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function factoresVetados(p: any, a: Avaliacao) {
  const fora: Record<string, 1> = {};
  ((p && p.v && p.v.vetos) || []).forEach((t: string) => { if (VETO_FACTOR[t]) fora[VETO_FACTOR[t]] = 1; });
  const jaMarcada: Record<string, 1> = {};
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  ((a && a.partes) || []).forEach((q: any) => {
    ((q.v && q.v.vetos) || []).forEach((t: string) => { if (VETO_FACTOR[t]) jaMarcada[VETO_FACTOR[t]] = 1; });
    if (q.d && q.d.mm >= FRACO_MM) jaMarcada.chuva = 1;
  });
  ((a && a.v && a.v.vetos) || []).forEach((t: string) => {
    const id = VETO_FACTOR[t];
    if (!id || jaMarcada[id]) return;
    if (id === 'chuva' && !(p && p.d && p.d.mm > 0)) return;
    fora[id] = 1;
  });
  return fora;
}

export type LinhaFactor = { id: string; nome: string; valor: string; texto: string; extra: string; fraco: boolean };

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function temNumeros(p: any): boolean {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return !!(p && p.v && p.v.factores && p.v.factores.some((f: any) => f.valor != null && f.texto));
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function numerosDaParte(p: any, a: Avaliacao): LinhaFactor[] {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const fs = p.v.factores.slice().sort((x: any, y: any) => {
    const ix = ORDEM.indexOf(x.id), iy = ORDEM.indexOf(y.id);
    return (ix < 0 ? ORDEM.length : ix) - (iy < 0 ? ORDEM.length : iy);
  });
  const vetados = factoresVetados(p, a);
  const dp = p.d;
  const linhas: LinhaFactor[] = [];
  for (const f of fs) {
    const v = valorDoFactor(f.id, f, dp);
    if (!v || !f.texto) continue;
    let texto = f.texto;
    if (f.id === 'chuva' && dp && dp.mm > 0 && texto === 'Sem chuva à vista') texto = 'Pode cair um aguaceiro';
    const fraco = !!vetados[f.id] || (f.id === 'chuva' && dp && dp.mm >= FRACO_MM)
      || !!(f.pontos != null && f.peso && f.pontos / f.peso < FRACO_RACIO);
    linhas.push({ id: f.id, nome: f.nome, valor: v, texto, extra: extraDoFactor(f, dp), fraco });
  }
  return linhas;
}

// ------------------------------------------------------------------- a maré
export type Mare = { linha: { h: number; v: number }[]; marcas: { h: number; min: number; v: number; tipo: string }[]; min: number; max: number };

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function mareDoDia(dias: any[], i: number): Mare | null {
  const d = dias[i];
  const c = d && d.mareCurva;
  const ms = (d && d.mares) || [];
  if (!c || !ms.length) return null;
  let min = Infinity, max = -Infinity;
  for (const x of dias) for (const p of x.mareCurva || []) { if (p.v < min) min = p.v; if (p.v > max) max = p.v; }
  if (!(max > min)) return null;
  return { linha: c, marcas: ms, min, max };
}

export function hora(h: number, m: number): string {
  return ('0' + h).slice(-2) + 'h' + ('0' + m).slice(-2);
}
