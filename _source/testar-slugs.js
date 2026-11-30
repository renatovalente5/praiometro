/* Testes do cadeado dos endereços. Correm em Node, sem browser.

   Isto não testa código — testa que uma promessa continua cumprida: os
   endereços que já foram emitidos não mudam, e as coordenadas em que eles
   assentam também não.

   Uma coordenada que se mexa parte TRÊS coisas ao mesmo tempo, e nenhuma
   delas dá erro à vista: o favorito guardado no browser de quem já lá esteve,
   o favorito guardado na conta (a base da conta indexa por essa string), e a chave
   deste cadeado. Por isso a coordenada é tão intocável como o slug. */
'use strict';
const fs = require('fs');
const path = require('path');
const S = require('../_build/lib/slug.js');

const RAIZ = path.dirname(__dirname);
const ler = (p) => JSON.parse(fs.readFileSync(path.join(RAIZ, p), 'utf8'));

let falhas = 0;
function erro(m) { falhas++; console.log('  ✗ ' + m); }
function ok(m) { console.log('  ✓ ' + m); }

const praias = ler('data/praias.json');
const cadeado = ler('_build/dados/slugs.json');
const concelhos = ler('_build/dados/concelhos.json');

/* ------------------------------------------------------------------- 1 */
console.log('\n== 1. a normalizar() é a mesma do app.js ==');
{
  const src = fs.readFileSync(path.join(RAIZ, 'assets/js/app.js'), 'utf8');
  const m = src.match(/function normalizar\(s\) \{[\s\S]*?\n {2}\}/);
  if (!m) erro('não encontrei a normalizar() em app.js — mudou de forma?');
  else {
    const doApp = new Function(m[0] + '; return normalizar;')();
    const dif = praias.filter(p => doApp(p.n) !== S.normalizar(p.n));
    if (dif.length) erro(`${dif.length} nomes normalizam diferente (ex.: ${dif[0].n})`);
    else ok(`igual à do app.js nas ${praias.length} praias`);
    /* O CAMPO `b` SAIU DO FICHEIRO a 25 de Agosto de 2026 e passou a ser
       derivado no carregamento — era exactamente `normalizar(n)` nos 996
       registos, portanto viajava em cada visita para dizer o que uma linha de
       JavaScript calcula em menos de um milissegundo. Poupou 6,1 KB
       comprimidos, 24 % do ficheiro.
       O que se verifica agora é que ele NÃO voltou: se alguém o reintroduzir
       à mão e ele divergir da função, a procura deixa de encontrar essas
       praias — e isso não dá erro nenhum a ninguém. */
    const comB = praias.filter(p => p.b != null);
    if (comB.length) {
      const difB = comB.filter(p => S.normalizar(p.n) !== p.b);
      if (difB.length) erro(`${difB.length} registos trazem um campo b que não bate com a normalizar() (ex.: ${difB[0].n})`);
      else ok(`${comB.length} registos trazem campo b, e batem certo (mas ele é derivável — pode sair)`);
    } else {
      ok('o campo b não está no ficheiro: é derivado no carregamento');
    }
  }
}

/* ------------------------------------------------------------------- 2 */
console.log('\n== 2. as coordenadas do cadeado continuam a existir ==');
{
  const ids = new Set(praias.map(S.id));
  const sumidas = Object.keys(cadeado).filter(id => !ids.has(id));
  if (sumidas.length) {
    erro(`${sumidas.length} coordenadas do cadeado já não existem no praias.json:`);
    sumidas.slice(0, 5).forEach(id => console.log(`      ${id} — ${cadeado[id].n}`));
    console.log('      (uma praia que se mexeu perde o favorito de quem a tinha)');
  } else ok(`as ${Object.keys(cadeado).length} coordenadas do cadeado estão todas lá`);

  if (ids.size !== praias.length) {
    erro(`${praias.length} praias dão só ${ids.size} coordenadas — há repetidas a 4 casas`);
  } else ok('nenhuma coordenada repetida a 4 casas (é a chave dos favoritos)');
}

/* ------------------------------------------------------------------- 3 */
/* O BROWSER TEM DE CHEGAR AO MESMO ENDEREÇO QUE O CADEADO. Desde 28 nov 2026
   cada praia é uma página em /<slug>/, gerada a partir do cadeado; o app.js
   não o carrega, calcula o slug do nome e do concelho (ou lê o campo `s`). Se
   os dois divergirem numa praia, quem a escolhe na caixa de procura fica com
   um endereço que dá 404 quando o partilha, e a página gerada abre a entrada
   em vez da praia. Lê-se a função DO app.js, como a normalizar() acima — uma
   cópia aqui dava razão a si própria. */
console.log('\n== 3. o browser calcula o endereço do cadeado ==');
{
  const src = fs.readFileSync(path.join(RAIZ, 'assets/js/app.js'), 'utf8');
  const tirar = (nome) => {
    const m = src.match(new RegExp('function ' + nome + '\\([^)]*\\) \\{[\\s\\S]*?\\n {2}\\}'));
    if (!m) erro(`não encontrei a ${nome}() em app.js — mudou de forma?`);
    return m ? m[0] : '';
  };
  const corpo = [tirar('normalizar'), tirar('slugificar'), tirar('enderecar'), tirar('tituloDe')];
  if (corpo.every(Boolean)) {
    const app = new Function('var PORSLUG = Object.create(null);\n' + corpo.join('\n')
      + '\nreturn { enderecar: enderecar, tituloDe: tituloDe, PORSLUG: PORSLUG };')();
    const copia = JSON.parse(JSON.stringify(praias));
    app.enderecar(copia);
    const maus = copia.filter(p => !cadeado[S.id(p)] || cadeado[S.id(p)].slug !== p.s);
    if (maus.length) {
      erro(`${maus.length} praias com o endereço do browser diferente do cadeado:`);
      maus.slice(0, 5).forEach(p => console.log(`      ${p.n} (${S.id(p)}): browser /${p.s}/, `
        + `cadeado /${(cadeado[S.id(p)] || {}).slug || '—'}/`));
      console.log('      (correr `node _source/gerar-slugs.js --escrever`, que escreve o campo s)');
    } else ok(`nas ${copia.length} praias o browser chega ao endereço do cadeado`);

    const comS = praias.filter(p => p.s);
    const der = S.derivados(praias);
    const aMais = comS.filter(p => der.get(S.id(p)) === p.s);
    if (aMais.length) erro(`${aMais.length} praias trazem um campo s que o browser já calcula — `
      + `sobra no ficheiro (ex.: ${aMais[0].n})`);
    else ok(`${comS.length} praias levam o campo s, e todas precisam dele`);

    /* O título do separador e o <title> da página gerada são o mesmo. */
    const titMaus = praias.filter(p => app.tituloDe(p) !== S.titulo(p));
    if (titMaus.length) erro(`${titMaus.length} títulos diferentes entre o app.js e o gerador `
      + `(ex.: «${app.tituloDe(titMaus[0])}» / «${S.titulo(titMaus[0])}»)`);
    else ok(`o título do separador e o da página gerada coincidem nas ${praias.length}`);
  }
}

/* ------------------------------------------------------------------- 4 */
console.log('\n== 4. o cadeado é consistente ==');
{
  const slugs = Object.values(cadeado).map(v => v.slug);
  const repetidos = slugs.filter((s, i) => slugs.indexOf(s) !== i);
  if (repetidos.length) erro(`slugs repetidos: ${[...new Set(repetidos)].join(', ')}`);
  else ok(`${slugs.length} slugs, todos distintos`);

  const maus = slugs.filter(s => !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(s));
  if (maus.length) erro(`slugs com forma inválida: ${maus.slice(0, 3).join(', ')}`);
  else ok('todos em minúsculas, sem acentos, sem hífenes a dobrar nem nas pontas');

  const sem = Object.keys(cadeado).filter(id => !cadeado[id].n || !cadeado[id].co);
  if (sem.length) erro(`${sem.length} entradas sem nome ou sem concelho`);
  else ok('todas trazem nome, concelho e distrito');

  /* As praias vivem na raiz do site, ao lado das pastas dele. */
  const reservados = slugs.filter(s => S.RESERVADOS.has(s));
  if (reservados.length) erro(`slugs com nome de pasta do site: ${reservados.join(', ')}`);
  else ok('nenhum tem o nome de uma pasta do site (assets, praias, metodologia…)');
}

/* ------------------------------------------------------------------- 5 */
/* TODA a praia tem endereço. Até 28 nov 2026 seis ficavam de fora (nome
   repetido no mesmo concelho); com uma página por praia, uma praia sem
   endereço era uma praia que não se podia partilhar. Ganharam o lado:
   praia-do-barril-oeste e praia-do-barril-leste. */
console.log('\n== 5. toda a praia tem endereço ==');
{
  const orfas = praias.filter(p => !cadeado[S.id(p)]);
  if (orfas.length) {
    erro(`${orfas.length} praias sem endereço:`);
    orfas.slice(0, 5).forEach(p => console.log(`      ${p.n} (${S.id(p)})`));
    console.log('      (correr `node _source/gerar-slugs.js` para ver o que fazer)');
  } else ok(`as ${praias.length} praias têm endereço`);
}

/* ------------------------------------------------------------------- 6 */
console.log('\n== 6. os concelhos ==');
{
  const semConcelho = praias.filter(p => !concelhos[S.id(p)]);
  if (semConcelho.length) erro(`${semConcelho.length} praias sem concelho atribuído`);
  else ok(`as ${praias.length} têm concelho e distrito (CAOP, Direcção-Geral do Território)`);
}

/* ------------------------------------------------------------------- 7 */
/* OS ENDEREÇOS ANTIGOS (desde 30 nov 2026): o de uma praia que mudou de nome,
   ou que se juntou a outra, fica no `antigos` da praia de hoje, e o
   _build/gerar.js escreve-o no _site/_redirects. Para isso continuar a ser
   verdade: um antigo nunca é o endereço de uma praia (taparia a página dela —
   as regras do _redirects ganham a qualquer ficheiro), nunca é de duas
   praias, nunca é uma pasta do site, e tem forma de endereço.
   E o campo `j` (as que se juntaram a esta, pela coordenada): é por ele que o
   favorito de quem tinha a que saiu passa para a que fica. Uma coordenada
   que esteja num `j` E na lista era a mesma praia duas vezes. */
console.log('\n== 7. os endereços antigos, e as praias que se juntaram ==');
{
  const vivos = new Set(Object.values(cadeado).map(v => v.slug));
  const vistos = new Map();
  let n = 0;
  const f0 = falhas;
  for (const [id, v] of Object.entries(cadeado)) {
    for (const a of v.antigos || []) {
      n++;
      if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(a)) erro(`antigo com forma inválida: ${a} (${v.n})`);
      if (vivos.has(a)) erro(`/${a}/ é antigo de «${v.n}» e endereço de uma praia — taparia a página dela`);
      if (S.RESERVADOS.has(a)) erro(`/${a}/ é antigo de «${v.n}» e nome de uma pasta do site`);
      if (vistos.has(a)) erro(`/${a}/ é antigo de duas praias: ${vistos.get(a)} e ${id}`);
      vistos.set(a, id);
    }
  }
  if (falhas === f0) ok(`${n} endereços antigos, cada um de uma praia só, nenhum por cima de uma página`);

  const ids = new Set(praias.map(S.id));
  const juntas = new Map();
  const f1 = falhas;
  for (const p of praias) {
    for (const j of p.j || []) {
      if (!/^-?\d+\.\d{4},-?\d+\.\d{4}$/.test(j)) erro(`«${p.n}» tem no j uma coordenada estranha: ${j}`);
      if (ids.has(j)) erro(`${j} está no j de «${p.n}» e ainda é uma praia da lista`);
      if (juntas.has(j)) erro(`${j} juntou-se a duas praias: «${juntas.get(j)}» e «${p.n}»`);
      juntas.set(j, p.n);
    }
  }
  if (falhas === f1) ok(`${juntas.size} praias juntas a outra, cada uma a uma só, e nenhuma ainda na lista`);
}

console.log('\n' + '='.repeat(54));
console.log('FALHAS: ' + falhas);
console.log('='.repeat(54));
process.exit(falhas ? 1 : 0);
