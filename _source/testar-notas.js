/* O formato das notas de todas as praias (assets/js/notas.js) e a ligação ao modelo.
   Correr:  node _source/testar-notas.js */
'use strict';
const path = require('path');
const RAIZ = path.dirname(__dirname);
require(path.join(RAIZ, 'assets/js/modelo.js'));
require(path.join(RAIZ, 'assets/js/notas.js'));
const N = globalThis.Notas, M = globalThis.Modelo;
const PRAIAS = require(path.join(RAIZ, 'data/praias.json'));

let falhas = 0;
function ver(nome, ok, extra) { console.log(`  ${ok ? '✓' : '✗'} ${nome}${extra ? '  ' + extra : ''}`); if (!ok) falhas++; }

console.log('\n== a cor sai da nota, pelos cortes do modelo ==');
{
  /* 20 000 dias inventados, com e sem vetos: a cor do modelo tem de ser a do corDe(nota). */
  let mal = 0, vistas = {}, s = 7;
  const acaso = () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
  for (let i = 0; i < 20000; i++) {
    const v = M.classificarDia({ ceu: acaso() * 100, vento: acaso() * 60, ar: 5 + acaso() * 35, agua: 12 + acaso() * 12,
      chuva: acaso() ** 3 * 100, mm: acaso() ** 6 * 6, ondas: acaso() * 4, rajada: acaso() * 90, mar: acaso() > .3 });
    if (v.nota == null) continue;
    vistas[v.cor] = (vistas[v.cor] || 0) + 1;
    if (N.corDe(v.nota) !== v.cor) mal++;
  }
  ver('20 000 dias: nenhuma cor diferente da do modelo', mal === 0, JSON.stringify(vistas));
  ver('e as três cores apareceram (o teste mediu mesmo)', Object.keys(vistas).length === 3);
}

console.log('\n== ida e volta ==');
{
  const todas = [null].concat(Array.from({ length: 101 }, (_, i) => i));
  const s = JSON.parse(JSON.stringify(N.codificar(todas)));
  ver('de 0 a 100, e a falta de nota, voltam iguais (também depois do JSON)', todas.every((v, i) => N.descodificar(s, i) === v));
  ver('um carácter por praia', s.length === todas.length);
  ver('fora da lista não inventa', N.descodificar(s, 500) === null && N.descodificar('', 0) === null && N.descodificar(undefined, 0) === null);
}

console.log('\n== cada nota na sua praia ==');
{
  const dias = ['2026-08-01', '2026-08-02'];
  const n = dias.map((_, d) => PRAIAS.map((p, i) => (i * 7 + d * 13) % 101));
  const f = { v: 1, t: 1785542400, k: N.chave(PRAIAS), dias, n: n.map(N.codificar), m: n.map(N.codificar), d: n.map(N.codificar) };
  const a = N.abrir(f, PRAIAS);
  ver('com a mesma lista, lê pelo lugar', !!a && PRAIAS.every((p, i) => a.nota(i, '2026-08-02') === n[1][i]));
  ver('um dia que o ficheiro não tem dá nada', a.nota(0, '2026-08-09') === null);
  ver('manhã e tarde', a.partes(3, '2026-08-01').manha === n[0][3] && a.partes(3, '2026-08-01').tarde === n[0][3]);
  /* A app antiga: outra ordem, uma praia que já saiu e sem uma das novas. */
  const outra = PRAIAS.slice(5).reverse().concat([{ n: 'Que já saiu', la: 1, lo: 1 }]);
  ver('com outra lista e sem os ids, recusa em vez de trocar praias', N.abrir(f, outra) === null);
  const b = N.abrir(f, outra, PRAIAS.map(N.id));
  ver('com os ids, cada nota vai para a praia certa', !!b && outra.slice(0, -1).every((p, i) => b.nota(i, '2026-08-01') === n[0][PRAIAS.indexOf(p)]));
  ver('a praia que o ficheiro não tem fica sem nota', b.nota(outra.length - 1, '2026-08-01') === null);
  ver('ids de outra lista também são recusados', N.abrir(f, outra, PRAIAS.slice(1).map(N.id)) === null);
  ver('outra versão do ficheiro é recusada', N.abrir({ ...f, v: 2 }, PRAIAS) === null && N.abrir(null, PRAIAS) === null && N.abrir({}, PRAIAS) === null);
  ver('trocar duas praias de lugar muda a chave', N.chave([PRAIAS[1], PRAIAS[0]]) !== N.chave([PRAIAS[0], PRAIAS[1]]));
}

console.log(falhas ? `\n${falhas} falha(s)` : '\ntudo certo');
process.exit(falhas ? 1 : 0);
