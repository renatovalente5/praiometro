// AS NOTAS DE TODAS AS PRAIAS: um Worker com relógio.
//
// Quatro vezes por dia pede a previsão de ~680 pontos à Open-Meteo, faz as contas com o modelo.js do site e guarda um
// ficheiro só (KV). O site e a app leem-no em https://praiometro.pt/notas.json.
//
// A Open-Meteo gratuita tem tecto por minuto (600), por hora (5000) e por dia (10 000), por endereço IP, e os Workers
// partilham os deles com outra gente. Por isso: lotes espaçados, espera quando responde 429, e se um turno não acabar o
// ficheiro anterior fica no ar e a hora seguinte tenta outra vez. Cada turno custa ~2000 chamadas.
import { DIAS, N, agrupar, datas, ficheiro, notasDoLote, serve } from './calculo.js';

const TURNOS = [5, 9, 14, 19]; // horas UTC: depois das corridas dos modelos, e antes de as pessoas acordarem
const LOTE = 100;              // 280 chamadas por lote
const PASSO = 31_000;          // dois lotes por minuto = 560
const dormir = (ms) => new Promise((r) => setTimeout(r, ms));

async function buscar(url) {
  const r = await fetch(url, { headers: { 'user-agent': 'praiometro.pt' }, signal: AbortSignal.timeout(40_000) });
  if (!r.ok) {
    const e = new Error('HTTP ' + r.status + ' ' + (await r.text().catch(() => '')).slice(0, 140));
    e.limite = r.status === 429;
    e.dia = /daily/i.test(e.message);
    throw e;
  }
  return r.json();
}

async function calcular(env) {
  const r = await env.SITE.fetch('https://praiometro.pt/data/praias.json');
  if (!r.ok) throw new Error('lista de praias: ' + r.status);
  const praias = await r.json();
  const agora = Date.now(), dias = datas(agora), grupos = agrupar(praias), porGrupo = [];
  for (let i = 0; i < grupos.length; i += LOTE) {
    const lote = grupos.slice(i, i + LOTE).map((g) => praias[g.rep]);
    const comeco = Date.now();
    for (let volta = 1; ; volta++) {
      try { porGrupo.push(...await notasDoLote(lote, dias, buscar)); break; }
      catch (e) {
        if (e.dia || volta >= 5) throw e;
        await dormir(e.limite ? 62_000 : 8_000);
      }
    }
    if (i + LOTE < grupos.length) await dormir(Math.max(0, PASSO - (Date.now() - comeco)));
  }
  const f = ficheiro(praias, grupos, porGrupo, dias, agora);
  if (!serve(f)) throw new Error('ficheiro com buracos a mais');
  await env.KV.put('ids', JSON.stringify(praias.map(N.id)));
  await env.KV.put('notas', JSON.stringify(f));
  return { praias: praias.length, pontos: grupos.length, ms: Date.now() - agora };
}

// O último turno que já devia ter corrido.
export function ultimoTurno(agora) {
  const d = new Date(agora);
  for (let dia = 0; dia < 2; dia++) {
    for (const h of [...TURNOS].reverse()) {
      const t = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - dia, h);
      if (t <= agora) return t;
    }
  }
}

const CABECA = {
  'content-type': 'application/json; charset=utf-8',
  'access-control-allow-origin': '*', // é público: a app e o site local também leem
  'x-content-type-options': 'nosniff',
};

export default {
  async fetch(req, env) {
    const { pathname } = new URL(req.url);
    if (req.method !== 'GET' && req.method !== 'HEAD') return new Response(null, { status: 405 });
    if (pathname === '/notas.json') {
      const s = await env.KV.get('notas', { cacheTtl: 120 });
      if (!s) return new Response('{}', { status: 503, headers: { ...CABECA, 'cache-control': 'no-store' } });
      const etag = 'W/"' + (/"t":(\d+)/.exec(s) || [, '0'])[1] + '"';
      const h = { ...CABECA, etag, 'cache-control': 'public, max-age=300, stale-while-revalidate=3600' };
      if (req.headers.get('if-none-match') === etag) return new Response(null, { status: 304, headers: h });
      return new Response(req.method === 'HEAD' ? null : s, { headers: h });
    }
    if (pathname === '/notas/ids.json') {
      const s = await env.KV.get('ids', { cacheTtl: 300 });
      return new Response(s || '[]', { status: s ? 200 : 503, headers: { ...CABECA, 'cache-control': s ? 'public, max-age=3600' : 'no-store' } });
    }
    if (pathname === '/notas/estado.json') {
      const s = await env.KV.get('estado');
      return new Response(s || '{}', { headers: { ...CABECA, 'cache-control': 'no-store' } });
    }
    return new Response('Não encontrado', { status: 404 });
  },

  // De hora a hora: corre se o último turno ainda não foi cumprido (é assim que um turno falhado se repete sozinho).
  async scheduled(ev, env) {
    const agora = Date.now();
    const antes = JSON.parse((await env.KV.get('estado')) || '{}');
    if (antes.ok && antes.ok >= ultimoTurno(agora)) return;
    const estado = { ...antes, tentou: agora };
    try {
      const r = await calcular(env);
      Object.assign(estado, { ok: Date.now(), erro: null, falhas: 0, ...r });
    } catch (e) {
      Object.assign(estado, { erro: String(e && e.message || e).slice(0, 300), falhas: (antes.falhas || 0) + 1 });
      console.error('notas', estado.erro);
    }
    await env.KV.put('estado', JSON.stringify(estado));
  },
};
export { DIAS };
