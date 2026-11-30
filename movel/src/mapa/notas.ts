// A nota de hoje das praias do mapa. Pede-se só a das praias que estão no ecrã quando o mapa pára, até 30 de
// cada vez, espalhadas pelo ecrã (escolherLote), para os pinos aparecerem por toda a zona e não só no meio.
// Cada nota fica guardada uma hora (em memória e no telemóvel, para o mapa sem rede mostrar as de hoje).
//
// A Open-Meteo gratuita conta cada praia de cada pedido como várias chamadas (uma por modelo, e o mar à parte)
// e tem tecto por minuto (600), por hora e por dia, POR TELEMÓVEL: cerca de 100 praias por minuto. Por isso há
// um travão: o mapa pede no máximo 80 praias por minuto e deixa folga para o Hoje. Se mesmo assim a Open-Meteo
// disser que chega (429), o mapa deixa de pedir sozinho e a folha mostra «Ver as notas aqui».
import AsyncStorage from '@react-native-async-storage/async-storage';
import type { Cor } from '../marca';
import { hojeDe } from '../previsao';
import type { Praia } from '../praias';
import { idDe } from '../praias';

export type Nota = { cor: Cor; nota: number | null; em: number };

const CHAVE = 'pm:mapa:notas';
const HORA = 60 * 60 * 1000;
export const LOTE = 30;
const POR_MINUTO = 80;

const memoria = new Map<string, Nota>();
let diaDaMemoria = '';
let lida = false;
const pedidos: { em: number; n: number }[] = [];

function hoje(): string {
  const d = new Date();
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
}

// À meia-noite as notas de ontem deixam de servir.
function acertarDia() {
  const d = hoje();
  if (d !== diaDaMemoria) { memoria.clear(); diaDaMemoria = d; }
}

export async function lerGuardadas(): Promise<void> {
  if (lida) return;
  lida = true;
  acertarDia();
  try {
    const s = await AsyncStorage.getItem(CHAVE);
    if (!s) return;
    const g = JSON.parse(s) as { dia: string; notas: Record<string, [Cor, number | null, number]> };
    if (g.dia !== diaDaMemoria) return;
    for (const [id, [cor, nota, em]] of Object.entries(g.notas)) if (!memoria.has(id)) memoria.set(id, { cor, nota, em });
  } catch {
    /* sem notas guardadas: o mapa pede-as */
  }
}

function guardar() {
  const notas: Record<string, [Cor, number | null, number]> = {};
  for (const [id, n] of memoria) notas[id] = [n.cor, n.nota, n.em];
  AsyncStorage.setItem(CHAVE, JSON.stringify({ dia: diaDaMemoria, notas })).catch(() => {});
}

export function notaDe(id: string): Nota | undefined {
  acertarDia();
  return memoria.get(id);
}

// Fresca = de hoje e com menos de uma hora.
export function precisaDeNota(id: string, agora = Date.now()): boolean {
  const n = notaDe(id);
  return !n || agora - n.em > HORA;
}

// Quantas praias ainda se podem pedir agora sem passar das 60 por minuto, e daqui a quanto tempo há vaga.
export function vaga(agora = Date.now()): { praias: number; esperar: number } {
  while (pedidos.length && agora - pedidos[0].em > 60_000) pedidos.shift();
  const usadas = pedidos.reduce((a, p) => a + p.n, 0);
  const praias = Math.max(0, POR_MINUTO - usadas);
  return { praias, esperar: praias > 0 || !pedidos.length ? 0 : 60_000 - (agora - pedidos[0].em) + 50 };
}

export type Resultado = 'ok' | 'limite' | 'sem-rede';

export async function buscarNotas(praias: Praia[]): Promise<Resultado> {
  if (!praias.length) return 'ok';
  pedidos.push({ em: Date.now(), n: praias.length });
  try {
    const res = await hojeDe(praias);
    acertarDia();
    const em = Date.now();
    for (const p of praias) {
      const v = res.get(idDe(p));
      if (v) memoria.set(idDe(p), { cor: v.cor, nota: v.nota, em });
    }
    guardar();
    return 'ok';
  } catch (e) {
    return String((e as Error)?.message || '').includes('429') ? 'limite' : 'sem-rede';
  }
}

// As praias a pedir, espalhadas pelo ecrã: começa pela do meio e escolhe sempre a que fica mais longe das já
// escolhidas e das que já têm nota (amostragem pelo ponto mais longe). Assim, 30 notas cobrem a zona toda, e ao
// aproximar enchem-se os buracos.
export function escolherLote<Q extends { sx: number; sy: number }>(faltam: Q[], comNota: Q[], meio: { x: number; y: number }, quantas: number): Q[] {
  const lote: Q[] = [];
  if (!faltam.length || quantas <= 0) return lote;
  const d2 = (a: { sx: number; sy: number }, x: number, y: number) => (a.sx - x) ** 2 + (a.sy - y) ** 2;
  // a distância de cada candidata ao conjunto (já com nota + escolhidas)
  const longe = faltam.map((q) => comNota.reduce((m, o) => Math.min(m, d2(q, o.sx, o.sy)), Infinity));
  const usada = faltam.map(() => false);
  while (lote.length < quantas && lote.length < faltam.length) {
    let i = -1;
    if (!lote.length && !comNota.length) {
      let m = Infinity;
      faltam.forEach((q, j) => { const e = d2(q, meio.x, meio.y); if (e < m) { m = e; i = j; } });
    } else {
      let m = -1;
      longe.forEach((e, j) => { if (!usada[j] && e > m) { m = e; i = j; } });
    }
    if (i < 0) break;
    usada[i] = true;
    const q = faltam[i];
    lote.push(q);
    faltam.forEach((o, j) => { if (!usada[j]) longe[j] = Math.min(longe[j], d2(o, q.sx, q.sy)); });
  }
  return lote;
}
