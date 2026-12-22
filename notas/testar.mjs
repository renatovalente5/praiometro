// As contas do Worker das notas, sem rede: respostas inventadas com a forma das da Open-Meteo.
//   node notas/testar.mjs
import { readFileSync } from 'node:fs';
import { M, N, DIAS, agrupar, datas, ficheiro, notasDoLote, serve } from './src/calculo.js';
const { MODELOS } = N, urlTempo = (ps) => N.urlTempo(ps, DIAS), urlMar = (ps) => N.urlMar(ps, DIAS);
import trabalhador, { ultimoTurno } from './src/index.js';

const PRAIAS = JSON.parse(readFileSync(new URL('../data/praias.json', import.meta.url), 'utf8'));
let falhas = 0;
const ver = (nome, ok, extra = '') => { console.log(`  ${ok ? '✓' : '✗'} ${nome}  ${extra}`); if (!ok) falhas++; };

const AGORA = Date.UTC(2026, 7, 14, 9, 20), D = datas(AGORA);
const horas = (ini = D[0], n = DIAS) => Array.from({ length: n * 24 }, (_, i) => {
  const d = new Date(ini + 'T00:00:00Z'); d.setUTCHours(i); return d.toISOString().slice(0, 16);
});
// O tempo de cada praia sai da latitude, para se saber de quem é cada resposta.
const tempo = (la, ini) => {
  const t = horas(ini), h = { time: t }, f = (v) => t.map(() => v);
  for (const m of MODELOS) Object.assign(h, {
    ['apparent_temperature_' + m]: f(27), ['wind_speed_10m_' + m]: t.map((x) => (+x.slice(11, 13) < 14 ? 6 : 6 + (la * 100) % 30)),
    ['wind_gusts_10m_' + m]: f(20), ['cloud_cover_' + m]: f(10), ['precipitation_' + m]: f(0), ['precipitation_probability_' + m]: f(0), ['weather_code_' + m]: f(0),
  });
  return { hourly: h };
};
const mar = (ini) => { const t = horas(ini); return { hourly: { time: t, sea_surface_temperature: t.map(() => 19), wave_height: t.map(() => 0.8) } }; };
const las = (u) => /latitude=([^&]+)/.exec(u)[1].split(',').map(Number);
const finge = async (u) => { const r = las(u).map((la) => (u.includes('marine') ? mar() : tempo(la))); return r.length === 1 ? r[0] : r; };

console.log('\n== os pontos ==');
const G = agrupar(PRAIAS);
ver('cada praia está num grupo, e só num', G.flatMap((g) => g.membros).sort((a, b) => a - b).every((v, i) => v === i) && G.flatMap((g) => g.membros).length === PRAIAS.length, `${G.length} pontos`);
ver('nenhum grupo mistura rio e mar', G.every((g) => new Set(g.membros.map((i) => !!PRAIAS[i].m)).size === 1));
ver('ninguém fica a mais de 6 km do ponto que a representa', G.every((g) => g.membros.every((i) => Math.hypot(PRAIAS[i].la - PRAIAS[g.rep].la, (PRAIAS[i].lo - PRAIAS[g.rep].lo) * .78) * 111.2 < 6)));
const custo = G.length * 28 / 10 + G.filter((g) => PRAIAS[g.rep].m).length * .2;
ver('quatro turnos por dia cabem nas 10 000 chamadas', custo * 4 < 9000, `${Math.round(custo)} por turno`);

console.log('\n== as notas ==');
const um = PRAIAS.filter((p) => p.m).slice(0, 3).concat(PRAIAS.filter((p) => !p.m).slice(0, 2));
const r = await notasDoLote(um, D, finge);
const certo = um.map((p) => D.map((d) => { const c = M.consenso(tempo(p.la), MODELOS), a = M.avaliarDia(c, p.m ? mar() : null, p, d); return [a.v.nota, a.partes[0].v.nota, a.partes[1].v.nota]; }));
ver('são as do modelo, praia a praia, com o mar só nas de mar', JSON.stringify(r) === JSON.stringify(certo));
ver('a manhã e a tarde são diferentes quando o vento muda (o teste mede mesmo)', r.some((x) => x[0][1] !== x[0][2]));
const so = await notasDoLote([um[0]], D, finge);
ver('uma praia só (a Open-Meteo responde com um objeto, e não com uma lista)', JSON.stringify(so[0]) === JSON.stringify(certo[0]));
let erro = null; try { await notasDoLote(um, D, async (u) => (await finge(u)).slice(1)); } catch (e) { erro = e; }
ver('uma resposta a menos é erro, e não notas trocadas', !!erro, erro && erro.message);
const ontem = new Date(D[0] + 'T12:00:00Z'); ontem.setUTCDate(ontem.getUTCDate() - 1);
const acores = await notasDoLote([um[0]], D, async (u) => (u.includes('marine') ? mar(ontem.toISOString().slice(0, 10)) : tempo(um[0].la, ontem.toISOString().slice(0, 10))));
ver('quando a resposta começa um dia antes (Açores à meia-noite), os dias não escorregam', acores[0][0][0] === certo[0][0][0] && acores[0][DIAS - 1][0] === null);

console.log('\n== o ficheiro ==');
const falso = G.map((g, q) => D.map((_, d) => [(q + d) % 101, (q + 2 * d) % 101, (q + 3 * d) % 101]));
const f = JSON.parse(JSON.stringify(ficheiro(PRAIAS, G, falso, D, AGORA))), a = N.abrir(f, PRAIAS);
ver('abre com a lista do site, e cada praia tem a nota do seu ponto', !!a && G.every((g, q) => g.membros.every((i) => a.nota(i, D[2]) === falso[q][2][0] && a.partes(i, D[2]).tarde === falso[q][2][2])));
ver('serve', serve(f));
ver('com um lote inteiro em falta, não serve', !serve(ficheiro(PRAIAS, G, falso.map((x, q) => (q < 100 ? null : x)), D, AGORA)));
ver('os endereços pedem os quatro modelos e os sete dias', urlTempo(um).includes(MODELOS.join(',')) && urlTempo(um).includes('forecast_days=7') && urlMar(um).includes('forecast_days=7'));

console.log('\n== os turnos ==');
const H = (d, h, m = 17) => Date.UTC(2026, 7, d, h, m);
ver('às 09h17 o turno é o das 9', ultimoTurno(H(14, 9)) === H(14, 9, 0));
ver('às 03h17 ainda é o das 19 da véspera', ultimoTurno(H(14, 3)) === H(13, 19, 0));
{
  const kv = new Map(); let pediu = 0;
  const env = { KV: { get: async (k) => kv.get(k) ?? null, put: async (k, v) => void kv.set(k, v) }, SITE: { fetch: async () => { pediu++; return new Response('x', { status: 500 }); } } };
  await trabalhador.scheduled({}, env);
  const e1 = JSON.parse(kv.get('estado'));
  ver('um turno que falha fica escrito e não apaga nada', e1.falhas === 1 && /500/.test(e1.erro) && !kv.has('notas'));
  await trabalhador.scheduled({}, env);
  ver('e a hora seguinte tenta outra vez', pediu === 2 && JSON.parse(kv.get('estado')).falhas === 2);
  kv.set('estado', JSON.stringify({ ok: Date.now() })); await trabalhador.scheduled({}, env);
  ver('com o turno cumprido, não gasta nada', pediu === 2);
  const vazio = await trabalhador.fetch(new Request('https://praiometro.pt/notas.json'), env);
  ver('sem ficheiro responde 503 e sem cache', vazio.status === 503 && vazio.headers.get('cache-control') === 'no-store');
  kv.set('notas', JSON.stringify(f));
  const cheio = await trabalhador.fetch(new Request('https://praiometro.pt/notas.json'), env), et = cheio.headers.get('etag');
  ver('com ficheiro, 200 e o mesmo conteúdo', cheio.status === 200 && (await cheio.text()) === kv.get('notas'));
  ver('e 304 a quem já o tem', (await trabalhador.fetch(new Request('https://praiometro.pt/notas.json', { headers: { 'if-none-match': et } }), env)).status === 304);
}
console.log(falhas ? `\n${falhas} falha(s)` : '\ntudo certo');
process.exit(falhas ? 1 : 0);
