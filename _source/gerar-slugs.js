/* Produz o cadeado dos endereços: _build/dados/slugs.json
   =============================================================
   Correr:  node _source/gerar-slugs.js
            node _source/gerar-slugs.js --escrever    (só este grava)

   Sem --escrever, mostra o que mudaria e não toca em nada. É de propósito:
   este ficheiro é um CADEADO, não uma saída de build.

   A REGRA: um slug emitido nunca muda. Desde 28 nov 2026 cada praia tem a sua
   página em praiometro.pt/<slug>/ — partilhada no WhatsApp, guardada nos
   favoritos do browser, no histórico de quem lá foi. Mudá-la é devolver 404 a
   essa gente toda. Por isso uma praia que já tem slug FICA com ele, mesmo que
   o OpenStreetMap lhe mude o nome. Só as praias novas ganham um slug calculado.

   Por isso o cadeado guarda também a COORDENADA. Se o dia em que o
   OpenStreetMap mexer 30 metros numa praia passar despercebido, parte-se três
   coisas ao mesmo tempo: o favorito de quem a tem no browser, o favorito de
   quem a tem na conta (a coluna praia_id na base da conta), e a chave deste
   ficheiro. O testar-slugs.js falha se qualquer uma das duas mudar.

   DESEMPATE das praias novas: o nome em slug; quando o nome se repete no
   ficheiro, mais o concelho («praia-fluvial-vila-verde»); quando se repete
   DENTRO do mesmo concelho (duas «Praia do Barril» em Tavira), mais o lado de
   uma em relação à outra — norte/sul ou oeste/leste, pelo eixo em que estão
   mais afastadas. Um número não: «praia-do-barril-2» não diz nada a ninguém e
   dependeria da ordem do ficheiro. O lado é geografia, e não muda. (Até 28 nov
   essas seis ficavam sem endereço nenhum; com uma página por praia, não pode
   haver praia sem endereço.)

   O BROWSER TEM DE CHEGAR AO MESMO ENDEREÇO. O app.js não carrega este
   ficheiro: calcula o slug do nome e do concelho com a mesma regra (a
   `derivados()` de _build/lib/slug.js é a cópia dela). Onde o cálculo não dá o
   que o cadeado diz — uma praia renomeada, as do mesmo nome no mesmo concelho,
   uma antiga cujo nome passou a repetir-se —, este programa escreve no
   data/praias.json o campo `s` com o slug do cadeado, e o browser usa esse.
   O testar-slugs.js falha se o browser divergir numa praia que seja. */
'use strict';
const fs = require('fs');
const path = require('path');
const S = require('../_build/lib/slug.js');

const RAIZ = path.dirname(__dirname);
const PRAIAS = path.join(RAIZ, 'data', 'praias.json');
const CONCELHOS = path.join(RAIZ, '_build', 'dados', 'concelhos.json');
const CADEADO = path.join(RAIZ, '_build', 'dados', 'slugs.json');

const ler = (p) => JSON.parse(fs.readFileSync(p, 'utf8'));
const praias = ler(PRAIAS);
const concelhos = ler(CONCELHOS);
const antigo = fs.existsSync(CADEADO) ? ler(CADEADO) : {};

/* O lado de `a` em relação a `b`, pelo eixo em que estão mais afastadas. */
function lado(a, b) {
  const dy = (a.la - b.la) * 111.2;
  const dx = (a.lo - b.lo) * 111.2 * Math.cos((a.la + b.la) / 2 * Math.PI / 180);
  if (Math.abs(dy) >= Math.abs(dx)) return dy > 0 ? 'norte' : 'sul';
  return dx > 0 ? 'leste' : 'oeste';
}

const novo = {};
const usados = new Map();            /* slug -> id */
const conflitos = [], renomeadas = [], novos = [], perdidos = [];

/* ------------------------------------------- 1. quem já tem slug fica com ele */
for (const p of praias) {
  const id = S.id(p);
  const c = concelhos[id];
  if (!c) { conflitos.push(`sem concelho: ${p.n} (${id})`); continue; }
  const v = antigo[id];
  if (!v) continue;
  if (v.n !== p.n) renomeadas.push(`«${v.n}» -> «${p.n}» fica em ${v.slug}`);
  novo[id] = { slug: v.slug, n: p.n, co: c.co, di: c.di };
  usados.set(v.slug, id);
}

/* ------------------------------------------------- 2. as novas ganham um */
const porBase = new Map();
for (const p of praias) {
  const b = S.slugificar(p.n);
  if (!porBase.has(b)) porBase.set(b, []);
  porBase.get(b).push(p);
}
for (const p of praias) {
  const id = S.id(p);
  const c = concelhos[id];
  if (!c || novo[id]) continue;
  const b = S.slugificar(p.n);
  const grupo = porBase.get(b);
  const co = S.slugificar(c.co);
  let candidatos;
  if (grupo.length === 1) candidatos = [b, `${b}-${co}`];
  else {
    const iguais = grupo.filter(x => (concelhos[S.id(x)] || {}).co === c.co);
    if (iguais.length === 1) candidatos = [`${b}-${co}`];
    else if (iguais.length === 2) {
      const l = lado(p, iguais.find(x => x !== p));
      candidatos = [`${b}-${l}`, `${b}-${co}-${l}`];
    } else {
      conflitos.push(`${iguais.length} «${p.n}» no concelho de ${c.co}: decidir à mão (${id})`);
      continue;
    }
  }
  const slug = candidatos.find(s => !S.RESERVADOS.has(s) && !usados.has(s));
  if (!slug) {
    conflitos.push(`${p.n} (${id}): ${candidatos.join(', ')} já estão tomados ou reservados`);
    continue;
  }
  novo[id] = { slug, n: p.n, co: c.co, di: c.di };
  usados.set(slug, id);
  novos.push(`${slug} (${id})`);
}

/* ------------------------------------- 3. as que saíram do data/praias.json */
const ids = new Set(praias.map(S.id));
for (const [id, v] of Object.entries(antigo)) {
  if (!ids.has(id)) perdidos.push(`${v.slug} (${id}) — ${v.n}`);
}

/* ------------------------------------------- 4. o campo `s` do browser */
const der = S.derivados(praias);
let comS = 0;
const mudaS = [];
for (const p of praias) {
  const v = novo[S.id(p)];
  if (!v) continue;
  const quer = der.get(S.id(p)) === v.slug ? undefined : v.slug;
  if (quer) comS++;
  if (p.s !== quer) {
    mudaS.push(`${p.n}: s ${p.s || '—'} -> ${quer || '—'}`);
    if (quer === undefined) delete p.s; else p.s = quer;
  }
}

/* ------------------------------------------------------------------ relatório */
const n = Object.keys(novo).length;
console.log(`praias            : ${praias.length}`);
console.log(`slugs             : ${n} (${new Set(Object.values(novo).map(v => v.slug)).size} distintos)`);
console.log(`mais comprido     : ${Math.max(...Object.values(novo).map(v => v.slug.length))} caracteres`);
console.log(`campo s           : ${comS} praias (onde o browser não chega lá pelo nome)`);
if (Object.keys(antigo).length) {
  console.log(`vs cadeado actual : ${novos.length} novos, ${renomeadas.length} renomeadas, ${perdidos.length} perdidos`);
  novos.forEach(m => console.log('  NOVO   ' + m));
  renomeadas.forEach(m => console.log('  NOME   ' + m));
  perdidos.forEach(m => console.log('  PERDEU ' + m));
}
mudaS.forEach(m => console.log('  CAMPO  ' + m));
if (conflitos.length) { console.log('\nPOR RESOLVER:'); conflitos.forEach(c => console.log('  ' + c)); }

/* O que impede a gravação: uma praia sem endereço, ou uma coordenada do
   cadeado que desapareceu (é o favorito de alguém a perder-se). Com --forcar,
   a coordenada perdida sai do cadeado — e o endereço dela deixa de abrir. */
const mau = conflitos.length || perdidos.length;
if (!process.argv.includes('--escrever')) {
  console.log('\n(simulação — usa --escrever para gravar)');
  process.exit(mau ? 1 : 0);
}
if (conflitos.length || (perdidos.length && !process.argv.includes('--forcar'))) {
  console.log('\nNÃO GRAVEI: há praias sem endereço, ou coordenadas do cadeado que desapareceram.');
  if (!conflitos.length) console.log('Se souberes o que estás a fazer, --forcar.');
  process.exit(1);
}
/* Chaves por ordem, para o diff de um commit se ler.
   NÃO usar `JSON.stringify(o, Object.keys(o).sort())`: um array no segundo
   argumento é um FILTRO de propriedades aplicado a TODOS os níveis, não uma
   ordenação — deixaria 989 objectos vazios, e o ficheiro até parece bem no
   tamanho. Ordena-se reconstruindo o objecto. */
const ordenar = (o) => Object.fromEntries(Object.keys(o).sort().map(k => [k, o[k]]));
fs.mkdirSync(path.dirname(CADEADO), { recursive: true });
fs.writeFileSync(CADEADO, JSON.stringify(ordenar(novo), null, 1) + '\n');
console.log(`\n${CADEADO} — ${(fs.statSync(CADEADO).size / 1024).toFixed(1)} KB`);
if (mudaS.length) {
  /* O MESMO FORMATO do actualizar-praias.js: uma praia por linha, pela ordem
     em que estão. Reescrever com outro formato punha o ficheiro inteiro no
     diff por causa de seis praias. */
  fs.writeFileSync(PRAIAS, '[\n' + praias.map((p) => JSON.stringify(p)).join(',\n') + '\n]\n');
  console.log(`${PRAIAS} — campo s em ${comS} praias`);
}
