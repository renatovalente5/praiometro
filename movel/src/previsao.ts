// A previsão: os mesmos dois pedidos do site à Open-Meteo (tempo e mar) e as mesmas contas do modelo.
// Guarda a última resposta de cada praia para quando não há rede (diz-se a hora a que foi buscada).
import AsyncStorage from '@react-native-async-storage/async-storage';
import { M, MODELOS } from './modelo';
import { Praia, idDe } from './praias';
import type { Cor } from './marca';

function urlTempo(pontos: Praia[], dias: number): string {
  return 'https://api.open-meteo.com/v1/forecast'
    + '?latitude=' + pontos.map((p) => p.la).join(',')
    + '&longitude=' + pontos.map((p) => p.lo).join(',')
    + '&hourly=temperature_2m,apparent_temperature,wind_speed_10m,wind_gusts_10m,'
    + 'wind_direction_10m,cloud_cover,precipitation,precipitation_probability,uv_index,weather_code'
    + '&daily=weather_code,precipitation_sum'
    + '&timezone=auto&forecast_days=' + dias
    + '&models=' + MODELOS.join(',');
}

function urlMar(pontos: Praia[], dias: number): string {
  return 'https://marine-api.open-meteo.com/v1/marine'
    + '?latitude=' + pontos.map((p) => p.la).join(',')
    + '&longitude=' + pontos.map((p) => p.lo).join(',')
    + '&hourly=sea_surface_temperature,wave_height,sea_level_height_msl'
    + '&timezone=auto&forecast_days=' + dias;
}

// Com uma coordenada a resposta é um objecto, com várias é um array.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function comoArray(x: any): any[] {
  return x == null ? [] : Array.isArray(x) ? x : [x];
}

async function buscar(url: string) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), 15000);
  try {
    const r = await fetch(url, { signal: ctl.signal });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    return await r.json();
  } finally {
    clearTimeout(t);
  }
}

export type Veredicto = { cor: Cor; nota: number | null; perigo?: boolean; perigos?: string[]; avisos?: string[]; vetos: string[]; frase?: string };
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type Avaliacao = { d: any; v: Veredicto; partes: any[]; media: number | null };
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type Previsao = { dias: any[]; avaliacoes: Avaliacao[]; buscadaEm: number; daReserva: boolean };

const CHAVE = (p: Praia) => 'pm:previsao:' + idDe(p);

function calcular(praia: Praia, tempo: unknown, mar: unknown): Omit<Previsao, 'buscadaEm' | 'daReserva'> {
  const cons = M.consenso(tempo, MODELOS);
  const dias = M.agregar(cons, mar, praia);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const avaliacoes: Avaliacao[] = dias.map((d: any) => M.avaliarDia(cons, mar, praia, d.dia));
  return { dias, avaliacoes };
}

// Seis dias de uma praia. Sem rede, usa a última que foi buscada — mas só se ainda tiver o dia de hoje.
export async function previsaoDe(praia: Praia): Promise<Previsao> {
  try {
    const [tempo, mar] = await Promise.all([
      buscar(urlTempo([praia], 6)),
      praia.m ? buscar(urlMar([praia], 6)).catch(() => null) : Promise.resolve(null),
    ]);
    const agora = Date.now();
    AsyncStorage.setItem(CHAVE(praia), JSON.stringify({ tempo, mar, em: agora })).catch(() => {});
    return { ...calcular(praia, tempo, mar), buscadaEm: agora, daReserva: false };
  } catch (e) {
    const guardada = await AsyncStorage.getItem(CHAVE(praia)).catch(() => null);
    if (guardada) {
      const g = JSON.parse(guardada);
      const r = calcular(praia, g.tempo, g.mar);
      const hoje = new Date().toISOString().slice(0, 10);
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const i = r.dias.findIndex((d: any) => d.dia >= hoje);
      if (i >= 0) {
        return { dias: r.dias.slice(i), avaliacoes: r.avaliacoes.slice(i), buscadaEm: g.em, daReserva: true };
      }
    }
    throw e;
  }
}

// O dia de hoje de várias praias de uma vez (a Open-Meteo aceita várias coordenadas no mesmo pedido).
export async function hojeDe(praias: Praia[]): Promise<Map<string, Veredicto>> {
  const res = new Map<string, Veredicto>();
  if (!praias.length) return res;
  const mares = praias.filter((p) => p.m);
  const [tempo, mar] = await Promise.all([
    buscar(urlTempo(praias, 1)),
    mares.length ? buscar(urlMar(mares, 1)).catch(() => null) : Promise.resolve(null),
  ]);
  const t = comoArray(tempo), m = comoArray(mar);
  const porMar = new Map<string, unknown>();
  mares.forEach((p, i) => porMar.set(idDe(p), m[i] ?? null));
  praias.forEach((p, i) => {
    if (!t[i]) return;
    try {
      const cons = M.consenso(t[i], MODELOS);
      const dias = M.agregar(cons, porMar.get(idDe(p)) ?? null, p);
      if (!dias || !dias[0]) return;
      const a = M.avaliarDia(cons, porMar.get(idDe(p)) ?? null, p, dias[0].dia);
      if (a && a.v) res.set(idDe(p), a.v);
    } catch {
      /* uma praia sem dados não deita as outras abaixo */
    }
  });
  return res;
}
