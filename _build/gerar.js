/* Monta a pasta _site/, que é o que vai para o ar.
   =============================================================
   Correr:  node _build/gerar.js

   Até hoje quem montava o site era o Jekyll do GitHub Pages, e o que o
   protegia era o `exclude:` do _config.yml — uma LISTA DE EXCLUSÕES. Quem
   acrescentasse um ficheiro novo ao repositório publicava-o sem dar por isso,
   e foi assim que o MODELO.md, o MONETIZACAO.md e o README.md estiveram na web.

   Aqui é ao contrário: nada vai para o _site/ a não ser que esteja escrito na
   ALLOW abaixo. Um ficheiro novo não é publicado enquanto alguém não decidir
   que sim, e essa decisão fica num diff.

   PORQUÊ SAIR DO JEKYLL: as páginas de praia vão ser geradas a partir de nomes
   do OpenStreetMap. Basta um `{{` num desses nomes para o Liquid rebentar, e
   quando o build do Pages falha o site NÃO dá erro nenhum — fica a servir a
   versão antiga e chega um email. Hoje nenhum dos 995 nomes tem chavetas
   (verificado), mas o OSM é editado por gente e não se controla.
*/
'use strict';
const fs = require('fs');
const path = require('path');

const RAIZ = path.dirname(__dirname);
const SAIDA = path.join(RAIZ, '_site');

/* O que é servido, e mais nada. */
const ALLOW = [
  /* O CNAME é INERTE em modo Actions: o Pages ignora-o e quem define o domínio
     é a definição em Settings (verificado — a API devolve cname=praiometro.pt
     e build_type=workflow). Fica na lista à mesma por duas razões: custa 13
     bytes, e é ele que devolve o domínio de graça no dia em que alguém voltar
     a publicar pela branch. Não é ele que sustenta o domínio hoje. */
  'CNAME',
  'index.html',
  'privacidade.html',
  '404.html',
  'robots.txt',
  'sitemap.xml',
  'manifest.webmanifest',
  'sw.js',
];
const ALLOW_PASTAS = ['assets', 'data', 'metodologia', 'nortada', 'praias'];

/* Nunca, aconteça o que acontecer. É uma rede por baixo da ALLOW: se alguém
   um dia acrescentar 'MODELO.md' à lista de cima por engano, isto apanha. */
const PROIBIDO = /(^|\/)(_source|_build|_site|\.git|\.github)(\/|$)|\.(md|py|yml|yaml)$|^LICENSE$/i;

function copiarFicheiro(rel) {
  const de = path.join(RAIZ, rel);
  if (!fs.existsSync(de)) throw new Error(`falta o ficheiro ${rel}`);
  const para = path.join(SAIDA, rel);
  fs.mkdirSync(path.dirname(para), { recursive: true });
  fs.copyFileSync(de, para);
  return fs.statSync(de).size;
}

function copiarPasta(rel, conta) {
  for (const nome of fs.readdirSync(path.join(RAIZ, rel))) {
    const sub = rel + '/' + nome;
    if (fs.statSync(path.join(RAIZ, sub)).isDirectory()) copiarPasta(sub, conta);
    else { conta.n++; conta.bytes += copiarFicheiro(sub); }
  }
}

fs.rmSync(SAIDA, { recursive: true, force: true });
fs.mkdirSync(SAIDA, { recursive: true });

const conta = { n: 0, bytes: 0 };
for (const f of ALLOW) { conta.n++; conta.bytes += copiarFicheiro(f); }
for (const d of ALLOW_PASTAS) copiarPasta(d, conta);

/* ------------------------------------------------- uma página por praia ----
   praiometro.pt/praia-do-furadouro/ em vez de /#Praia%20do%20Furadouro.
   O GitHub Pages não reescreve endereços: para /praia-do-furadouro/ dar 200
   tem de haver lá um index.html. É a MESMA aplicação — o app.js lê a praia
   do caminho —, e o que muda é só o <head>: título, descrição, canonical e o
   cartão de partilha, que é o que o WhatsApp mostra em vez do da entrada.

   NASCEM FORA DO GOOGLE (noindex, follow) e FORA DO SITEMAP — as duas metades
   sempre juntas, como na privacidade. 1309 páginas com o mesmo texto e só o
   nome trocado é o que o Google trata como conteúdo em massa, e o plano de SEO
   (_source/SEO.md) abre-as às poucas, quando tiverem texto próprio.

   O modelo é o index.html, e cada troca tem de acontecer EXACTAMENTE uma vez:
   se alguém mexer no <head> da entrada e uma das metas deixar de bater, a
   construção pára aqui em vez de publicar 1309 páginas com o canonical da
   entrada — que diria ao Google que são todas a página inicial. */
const praiasGeradas = [];
{
  const S = require('./lib/slug.js');
  const praias = JSON.parse(fs.readFileSync(path.join(RAIZ, 'data/praias.json'), 'utf8'));
  const cadeado = JSON.parse(fs.readFileSync(path.join(RAIZ, '_build/dados/slugs.json'), 'utf8'));
  const modelo = fs.readFileSync(path.join(SAIDA, 'index.html'), 'utf8');
  const esc = (s) => String(s).replace(/[&<>"]/g, c =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const trocar = (html, re, novo, oque) => {
    let n = 0;
    const r = html.replace(re, () => { n++; return novo; });
    if (n !== 1) {
      console.error(`NÃO PUBLICAR — no index.html, «${oque}» aparece ${n} vezes (esperava 1)`);
      console.error('   as páginas de praia trocam essa linha; mudou a forma do <head>?');
      process.exit(1);
    }
    return r;
  };
  /* Os nomes das pastas que já lá estão: uma praia nunca escreve por cima. */
  const ocupados = new Set(fs.readdirSync(SAIDA));
  const vistos = new Set();
  for (const p of praias) {
    const v = cadeado[S.id(p)];
    if (!v) {
      console.error(`NÃO PUBLICAR — «${p.n}» (${S.id(p)}) não tem endereço no cadeado`);
      console.error('   correr: node _source/gerar-slugs.js --escrever');
      process.exit(1);
    }
    const slug = v.slug;
    if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(slug) || S.RESERVADOS.has(slug)
        || ocupados.has(slug) || vistos.has(slug)) {
      console.error(`NÃO PUBLICAR — o endereço «${slug}» de «${p.n}» é inválido, reservado ou repetido`);
      process.exit(1);
    }
    vistos.add(slug);
    const url = `https://praiometro.pt/${slug}/`;
    const titulo = esc(S.titulo(p));
    const desc = esc(S.DESCRICAO);
    let h = modelo;
    h = trocar(h, /<title>[^<]*<\/title>/, `<title>${titulo}</title>`, '<title>');
    h = trocar(h, /<meta name="description" content="[^"]*" \/>/,
      `<meta name="description" content="${desc}" />\n`
      + '  <meta name="robots" content="noindex, follow" />', 'meta description');
    h = trocar(h, /<link rel="canonical" href="https:\/\/praiometro\.pt\/" \/>/,
      `<link rel="canonical" href="${url}" />`, 'canonical');
    h = trocar(h, /<meta property="og:url" content="https:\/\/praiometro\.pt\/" \/>/,
      `<meta property="og:url" content="${url}" />`, 'og:url');
    h = trocar(h, /<meta property="og:title" content="[^"]*" \/>/,
      `<meta property="og:title" content="${titulo}" />`, 'og:title');
    h = trocar(h, /<meta property="og:description" content="[^"]*" \/>/,
      `<meta property="og:description" content="${desc}" />`, 'og:description');
    const alvo = path.join(SAIDA, slug, 'index.html');
    fs.mkdirSync(path.dirname(alvo), { recursive: true });
    fs.writeFileSync(alvo, h);
    conta.n++; conta.bytes += Buffer.byteLength(h);
    praiasGeradas.push(slug + '/index.html');
  }
  const sobra = Object.keys(cadeado).length - praias.length;
  if (sobra) {
    console.error(`NÃO PUBLICAR — o cadeado tem ${Object.keys(cadeado).length} endereços para ${praias.length} praias`);
    console.error('   correr: node _source/testar-slugs.js');
    process.exit(1);
  }
  console.log(`praias: ${praiasGeradas.length} páginas, uma por praia, em /<slug>/`);

  /* ------------------------------------------- os endereços antigos ----
     Uma praia que mudou de nome, ou que se juntou a outra, deixou para trás o
     endereço que tinha — e esse endereço anda em conversas do WhatsApp, nos
     favoritos do browser, no histórico. O cadeado guarda-os (`antigos`), e
     aqui viram o _site/_redirects: a Cloudflare lê-o na publicação (não o
     serve) e responde a cada um com um 301 para o endereço de hoje. Com e sem
     a barra do fim, porque a regra casa com o caminho exacto.

     UM ANTIGO NUNCA TAPA UMA PÁGINA. As regras do _redirects ganham a
     qualquer ficheiro que exista no mesmo caminho: uma página de praia atrás
     de um reencaminhamento ficava inalcançável, e sem erro nenhum à vista. */
  const linhas = [];
  const antigos = new Set();
  for (const v of Object.values(cadeado)) {
    for (const a of v.antigos || []) {
      if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(a) || S.RESERVADOS.has(a) || ocupados.has(a)
          || vistos.has(a) || antigos.has(a)) {
        console.error(`NÃO PUBLICAR — o endereço antigo «${a}» de «${v.n}» é inválido, reservado, `
          + 'repetido, ou taparia uma página que existe');
        process.exit(1);
      }
      antigos.add(a);
      linhas.push(`/${a}/ /${v.slug}/ 301`, `/${a} /${v.slug}/ 301`);
    }
  }
  /* O tecto da Cloudflare para um _redirects: 2000 regras estáticas. Acima
     disso as que sobram eram ignoradas sem aviso — passa-se ao Bulk Redirects. */
  if (linhas.length > 2000) {
    console.error(`NÃO PUBLICAR — ${linhas.length} reencaminhamentos, e o _redirects aceita 2000`);
    process.exit(1);
  }
  fs.writeFileSync(path.join(SAIDA, '_redirects'),
    '# Endereços antigos das praias (renomeadas, ou juntas a outra) -> o de hoje.\n'
    + '# Escrito pelo _build/gerar.js a partir do _build/dados/slugs.json: não editar.\n'
    + linhas.join('\n') + (linhas.length ? '\n' : ''));
  conta.n++;
  console.log(`endereços antigos: ${antigos.size}, com um 301 para o de hoje (_redirects)`);
}

/* ------------------------------------------------------ a página do mapa ----
   praiometro.pt/mapa/ é a mesma aplicação com o Mapa aberto. No computador os
   dois estão sempre à vista e isto só muda o título; no telemóvel é a segunda
   vista, e o `data-vista` já vem escrito para não piscar o Início antes.
   Nasce fora do Google como as páginas de praia, e pela mesma razão: ainda não
   tem texto dela. */
{
  const alvo = path.join(SAIDA, 'mapa', 'index.html');
  if (fs.existsSync(alvo)) { console.error('NÃO PUBLICAR — já havia um /mapa/'); process.exit(1); }
  const TITULO = 'Mapa das praias de Portugal — Praiómetro';
  const DESC = 'Todas as praias de Portugal num mapa, com a nota de hoje e dos próximos cinco dias.';
  let h = fs.readFileSync(path.join(SAIDA, 'index.html'), 'utf8');
  for (const [oque, re, novo] of [
    ['<title>', /<title>[^<]*<\/title>/g, `<title>${TITULO}</title>`],
    ['meta description', /<meta name="description" content="[^"]*" \/>/g,
      `<meta name="description" content="${DESC}" />\n  <meta name="robots" content="noindex, follow" />`],
    ['canonical', /<link rel="canonical" href="https:\/\/praiometro\.pt\/" \/>/g, '<link rel="canonical" href="https://praiometro.pt/mapa/" />'],
    ['og:url', /<meta property="og:url" content="https:\/\/praiometro\.pt\/" \/>/g, '<meta property="og:url" content="https://praiometro.pt/mapa/" />'],
    ['og:title', /<meta property="og:title" content="[^"]*" \/>/g, `<meta property="og:title" content="${TITULO}" />`],
    ['og:description', /<meta property="og:description" content="[^"]*" \/>/g, `<meta property="og:description" content="${DESC}" />`],
    ['data-vista do <body>', /<body class="tem-app" data-vista="inicio">/g, '<body class="tem-app" data-vista="mapa">'],
    ['a vista escolhida (Início)', / data-vista="inicio" aria-label="Início" aria-current="page"/g, ' data-vista="inicio" aria-label="Início"'],
    ['a vista escolhida (Mapa)', / data-vista="mapa" aria-label="Mapa"/g, ' data-vista="mapa" aria-label="Mapa" aria-current="page"'],
  ]) {
    const n = (h.match(re) || []).length;
    if (n !== 1) { console.error(`NÃO PUBLICAR — no index.html, «${oque}» aparece ${n} vezes (esperava 1)`); process.exit(1); }
    h = h.replace(re, () => novo);
  }
  fs.mkdirSync(path.dirname(alvo), { recursive: true });
  fs.writeFileSync(alvo, h);
  conta.n++; conta.bytes += Buffer.byteLength(h);
}

/* ---------------------------------------------------------- os cabeçalhos ----
   Os mosaicos do mapa e o motor quase nunca mudam: o browser guarda-os. O tipo
   dos mosaicos vai escrito porque é ele que faz a Cloudflare comprimi-los. */
fs.writeFileSync(path.join(SAIDA, '_headers'), `/mosaicos/*
  Content-Type: application/x-protobuf
  Cache-Control: public, max-age=2592000, stale-while-revalidate=31536000
  Access-Control-Allow-Origin: *

/assets/mapa/maplibre-gl-*
  Cache-Control: public, max-age=31536000, immutable

/assets/mapa/letras/*
  Content-Type: application/x-protobuf
  Cache-Control: public, max-age=2592000, stale-while-revalidate=31536000

/assets/mapa/pastilhas/*
  Cache-Control: public, max-age=2592000, stale-while-revalidate=31536000
`);
conta.n++;

/* ------------------------------------------- a versão do service worker */
/* O `sw.js` tem um `__VERSAO__` e é AQUI que ele é preenchido, com um resumo
   do conteúdo dos ficheiros que ele guarda. Um número escrito à mão era a
   armadilha clássica dos service workers: no dia em que alguém mudasse o CSS
   e se esquecesse de o subir, metade das pessoas ficava com o site antigo
   PARA SEMPRE, e sem um erro à vista. Assim, mexer no CSS muda a versão. */
{
  const crypto = require('crypto');
  const h = crypto.createHash('sha256');
  for (const f of ['index.html', 'assets/css/estilo.css', 'assets/css/texto.css',
                   'assets/js/modelo.js', 'assets/js/notas.js', 'assets/js/mapa.js', 'assets/js/app.js',
                   'assets/js/favoritos.js', 'assets/js/conta.js', 'assets/mapa/desenho.js', 'assets/mapa/estilo.js',
                   'assets/mapa/espanha.json', 'assets/mapa/terras.json', 'data/praias.json', 'manifest.webmanifest']) {
    h.update(fs.readFileSync(path.join(RAIZ, f)));
  }
  const versao = h.digest('hex').slice(0, 12);
  const alvo = path.join(SAIDA, 'sw.js');
  const src = fs.readFileSync(alvo, 'utf8');
  if (!src.includes('__VERSAO__')) {
    console.error('NÃO PUBLICAR — o sw.js não tem __VERSAO__ para preencher');
    process.exit(1);
  }
  fs.writeFileSync(alvo, src.replace('__VERSAO__', versao));

  /* E A MESMA VERSÃO NOS URLS DOS FICHEIROS que as páginas carregam. Sem isto
     há uma janela em que o service worker serve o `app.js` VELHO por baixo do
     `index.html` NOVO: a navegação vai primeiro à rede e traz o HTML de hoje,
     os ficheiros respondem da cache e só se actualizam por trás. Foi
     reportado — o gráfico das marés apareceu estreito e centrado, porque o
     JavaScript antigo escrevia um viewBox de 300 unidades num HTML que já não
     tinha o `preserveAspectRatio="none"` que o esticava.
     Com a versão no URL, HTML novo pede ficheiros novos, e os dois nunca se
     misturam. */
  let carimbadas = 0;
  (function andar(dir) {
    for (const nome of fs.readdirSync(dir)) {
      const abs = path.join(dir, nome);
      if (fs.statSync(abs).isDirectory()) { andar(abs); continue; }
      if (!/\.html$/.test(nome)) continue;
      const antes = fs.readFileSync(abs, 'utf8');
      const depois = antes.replace(/(["'])(\/assets\/(?:js|css|mapa)\/[^"'?]+\.(?:js|css))\1/g,
                                   (_, q, u) => q + u + '?v=' + versao + q);
      if (depois !== antes) { fs.writeFileSync(abs, depois); carimbadas++; }
    }
  })(SAIDA);
  console.log('service worker: versão ' + versao + ' (carimbada em ' + carimbadas + ' páginas)');
}

/* ------------------------------------------------- o lastmod do sitemap ----
   A DATA DE ALTERAÇÃO SAI DO GIT, e não da cabeça de quem editou o XML.
   As três datas estavam escritas à mão e ficaram para trás: a /metodologia/
   declarava 6 de Agosto e tinha sete commits desde então, o último com +211
   linhas de conteúdo. Um `lastmod` que mente é pior do que `lastmod` nenhum —
   o plano de SEO usa a indexação dessa página como porta de decisão, e estava
   a medi-la contra um sinal que o próprio site suprimia.

   E NÃO se põe a data de hoje: é isso mesmo que o comentário dentro do
   sitemap.xml proíbe, e com razão — um gerador que carimba hoje em centenas de
   URLs todos os dias ensina o Google, em duas semanas, que o lastmod deste
   site não quer dizer nada, e esse sinal não se recupera. O que se põe é a
   data do último commit QUE TOCOU NAQUELE FICHEIRO.

   Quando o git não sabe responder — clone raso, que é o que o
   actions/checkout faz por omissão — deixa-se a data que lá está e diz-se.
   Melhor uma data velha e estável do que uma inventada. */
{
  const alvo = path.join(SAIDA, 'sitemap.xml');
  const doUrl = (loc) => {
    const caminho = loc.replace(/^https?:\/\/[^/]+/, '');
    if (caminho === '/') return 'index.html';
    if (caminho.endsWith('/')) return caminho.slice(1) + 'index.html';
    return caminho.slice(1);
  };
  let xml = fs.readFileSync(alvo, 'utf8');
  let mudadas = 0, semGit = 0;
  xml = xml.replace(/<loc>([^<]+)<\/loc>(\s*)<lastmod>([^<]+)<\/lastmod>/g,
    (todo, loc, espaco, antiga) => {
      const rel = doUrl(loc);
      if (!fs.existsSync(path.join(RAIZ, rel))) { semGit++; return todo; }
      let data = '';
      try {
        data = require('child_process')
          .execFileSync('git', ['log', '-1', '--format=%cs', '--', rel],
                        { cwd: RAIZ, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] })
          .trim();
      } catch (e) { data = ''; }
      if (!/^\d{4}-\d{2}-\d{2}$/.test(data)) { semGit++; return todo; }
      if (data !== antiga) mudadas++;
      return `<loc>${loc}</loc>${espaco}<lastmod>${data}</lastmod>`;
    });
  fs.writeFileSync(alvo, xml);
  if (semGit) {
    console.log(`sitemap: ${semGit} lastmod ficaram como estavam — o git não respondeu`);
    console.log('   (clone raso? o workflow precisa de fetch-depth: 0)');
  }
  console.log(`sitemap: ${mudadas} lastmod actualizados a partir do git`);
}

/* Aqui escrevia-se um .nojekyll. Foi tirado por não servir para nada, das
   duas maneiras: publicado por Action o Jekyll não chega a correr, e mesmo
   que corresse o ficheiro nunca lá chegava — o upload-pages-artifact exclui
   dotfiles por omissão. Verificado: /.nojekyll dava 404 com ele escrito.
   Um ficheiro que finge proteger é pior do que ficheiro nenhum. */

/* ------------------------------------------------ o build tem de falhar */
const saiu = [];
(function andar(dir, base) {
  for (const nome of fs.readdirSync(dir)) {
    const abs = path.join(dir, nome);
    const rel = base ? base + '/' + nome : nome;
    if (fs.statSync(abs).isDirectory()) andar(abs, rel);
    else saiu.push(rel);
  }
})(SAIDA, '');

const intrusos = saiu.filter(f => PROIBIDO.test(f));
if (intrusos.length) {
  console.error('NÃO PUBLICAR — foi parar ao _site/ o que não devia:');
  intrusos.forEach(f => console.error('   ' + f));
  process.exit(1);
}
for (const obrigatorio of ['CNAME', 'index.html', 'robots.txt', 'sitemap.xml', 'sw.js', '_redirects', '_headers', 'mapa/index.html',
                           'assets/css/estilo.css', 'assets/css/texto.css',
                           'assets/mapa/maplibre-gl-6.23.1.mjs', 'assets/mapa/maplibre-gl-6.23.1-worker.mjs',
                           'assets/mapa/letras/forte/0-255.pbf', 'assets/mapa/letras/media/0-255.pbf',
                           'assets/mapa/pastilhas/claro@2x.png', 'assets/mapa/pastilhas/escuro@2x.json',
                           'data/praias.json', 'data/mapa.json', 'metodologia/index.html',
                           'nortada/index.html', 'praias/index.html',
                           'praias/norte/index.html', 'praias/algarve/index.html',
                           'praia-do-furadouro/index.html', 'praia-do-barril-leste/index.html']) {
  if (!saiu.includes(obrigatorio)) {
    console.error(`NÃO PUBLICAR — falta ${obrigatorio} no _site/`);
    process.exit(1);
  }
}
if (fs.readFileSync(path.join(SAIDA, 'CNAME'), 'utf8').trim() !== 'praiometro.pt') {
  console.error('NÃO PUBLICAR — o CNAME não diz praiometro.pt');
  process.exit(1);
}

/* Um COMENTÁRIO MAL FECHADO em CSS não desequilibra chavetas nenhumas e não dá
   erro em lado nenhum: o parser limita-se a engolir em silêncio a regra que vem
   a seguir. Aconteceu mesmo — um corte levou a abertura de um comentário, ficou
   texto solto com um fecho no fim, e a tira dos seis dias perdeu o
   `display: grid` sem uma única linha de aviso em lado nenhum. Isto custa dez
   milissegundos e apanha-o.
   (E sim: a primeira versão deste comentário citava os dois símbolos e fechava
   a si própria a meio. Por isso não se citam.) */
for (const css of saiu.filter(f => f.endsWith('.css'))) {
  const t = fs.readFileSync(path.join(SAIDA, css), 'utf8');
  let i = 0, abertos = 0, orfao = -1;
  while (i < t.length) {
    if (t.startsWith('/*', i)) { if (!abertos) abertos = 1; i += 2; continue; }
    if (t.startsWith('*/', i)) {
      if (!abertos) { orfao = i; break; }
      abertos = 0; i += 2; continue;
    }
    i++;
  }
  if (orfao >= 0 || abertos) {
    const linha = t.slice(0, orfao < 0 ? t.length : orfao).split('\n').length;
    console.error(`NÃO PUBLICAR — ${css} tem um comentário ${orfao >= 0 ? 'fechado sem abrir' : 'por fechar'} na linha ${linha}`);
    console.error('   um comentário mal fechado engole a regra seguinte em silêncio');
    process.exit(1);
  }
}

console.log(`_site/ — ${saiu.length} ficheiros, ${(conta.bytes / 1024).toFixed(0)} KB`);
const dePraia = new Set(praiasGeradas);
for (const f of saiu.filter(f => !f.startsWith('assets/') && !f.startsWith('data/') && !dePraia.has(f)).sort()) {
  console.log('   ' + f);
}
console.log(`   <slug>/index.html — ${praiasGeradas.length} páginas de praia`);
console.log(`   assets/ e data/ — ${saiu.filter(f => f.startsWith('assets/') || f.startsWith('data/')).length} ficheiros`);
