// As contas do Worker das notas, sem Worker: correm também no Node (testar.mjs).
// O modelo e o formato são os do site, importados e não copiados.
import '../../assets/js/modelo.js';
import '../../assets/js/notas.js';

export const M = globalThis.Modelo;
export const N = globalThis.Notas;

export const DIAS = 7; // hoje e mais seis: depois da meia-noite continua a haver seis à frente

// UM PONTO POR VIZINHANÇA. A previsão vem em quadrados de 7 a 25 km, e praias a 3 ou 4 km uma da outra recebem os
// mesmos números. Medido a 22 dez 2026 nas 1303 praias, uma semana de inverno e uma de agosto: com esta grelha são
// 678 pontos, 91 % das notas saem IGUAIS às de pedir a própria praia, o erro médio é de 0,23 pontos e a cor muda em
// 0,4 %. Uma praia de rio nunca se junta a uma de mar (a de mar conta a água e as ondas).
const GRAU_LAT = 0.035, GRAU_LON = 0.045;
export function agrupar(praias) {
  const g = new Map();
  praias.forEach((p, i) => {
    const k = Math.round(p.la / GRAU_LAT) + '|' + Math.round(p.lo / GRAU_LON) + '|' + (p.m ? 1 : 0);
    if (!g.has(k)) g.set(k, []);
    g.get(k).push(i);
  });
  return [...g.values()].map((membros) => {
    const la = membros.reduce((s, i) => s + praias[i].la, 0) / membros.length;
    const lo = membros.reduce((s, i) => s + praias[i].lo, 0) / membros.length;
    const longe = (i) => (praias[i].la - la) ** 2 + ((praias[i].lo - lo) * 0.78) ** 2;
    const rep = membros.reduce((a, b) => (longe(b) < longe(a) ? b : a));
    return { rep, membros };
  });
}

// A data de hoje em Lisboa, e os DIAS a seguir. Conta-se por DATAS e não por posições: às 00h20 de Lisboa ainda é
// ontem nos Açores, e a resposta deles começa um dia antes.
export function datas(agora) {
  const hoje = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Lisbon' }).format(agora);
  return Array.from({ length: DIAS }, (_, i) => {
    const d = new Date(hoje + 'T12:00:00Z');
    d.setUTCDate(d.getUTCDate() + i);
    return d.toISOString().slice(0, 10);
  });
}

const lista = (x) => (x == null ? [] : Array.isArray(x) ? x : [x]);
// Um lote de praias (os representantes): as duas respostas, e as notas de cada um.
export async function notasDoLote(ps, dias, buscar) {
  const comMar = ps.filter((p) => p.m);
  const [t, m] = await Promise.all([
    buscar(N.urlTempo(ps, DIAS)),
    comMar.length ? buscar(N.urlMar(comMar, DIAS)) : Promise.resolve(null),
  ]);
  if (lista(t).length !== ps.length) throw new Error('tempo: ' + lista(t).length + ' respostas para ' + ps.length + ' praias');
  if (lista(m).length !== comMar.length) throw new Error('mar: ' + lista(m).length + ' respostas para ' + comMar.length + ' praias');
  return N.doLote(ps, t, m, dias);
}

// O ficheiro que se publica (o formato está em assets/js/notas.js).
export function ficheiro(praias, grupos, porGrupo, dias, agora) {
  const vazio = () => dias.map(() => new Array(praias.length).fill(null));
  const n = vazio(), m = vazio(), t = vazio();
  grupos.forEach((g, q) => {
    const r = porGrupo[q];
    if (!r) return;
    for (const i of g.membros) dias.forEach((_, d) => { [n[d][i], m[d][i], t[d][i]] = r[d]; });
  });
  return {
    v: 1, t: Math.floor(agora / 1000), k: N.chave(praias), dias,
    n: n.map(N.codificar), m: m.map(N.codificar), d: t.map(N.codificar),
  };
}

// Um ficheiro com buracos a mais não substitui o anterior.
export function serve(f) {
  const cheias = f.n.slice(0, 5).map((s) => 1 - (s.split(' ').length - 1) / s.length);
  return Math.min(...cheias) >= 0.97;
}
