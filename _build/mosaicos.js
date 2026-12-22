/* Junta os mosaicos do mapa ao _site/, em /mosaicos/{z}/{x}/{y}.pbf.
   =============================================================
   Correr:  node _build/mosaicos.js          (depois do _build/gerar.js)
            MOSAICOS=ficheiro.tar.gz node _build/mosaicos.js   (sem descarregar)

   São 12 mil ficheiros pequenos (118 MB) que só mudam quando se refaz a base do
   mapa. No git fariam o repositório crescer para sempre; por isso vivem num só
   arquivo, numa Release do GitHub, e o que está aqui é a impressão digital
   dele. Um arquivo trocado, cortado ou com um caminho estranho pára a
   publicação — nunca chega ao site.

   PORQUE É QUE SÃO NOSSOS: um mapa que pede mosaicos a outro servidor diz-lhe
   quem está a ver e que sítio está a ver. Assim quem abre o mapa só fala com o
   praiometro.pt. */
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { execFileSync } = require('child_process');

const RAIZ = path.dirname(__dirname);
const SITE = path.join(RAIZ, '_site');
const DESTINO = path.join(SITE, 'mosaicos');
const M = JSON.parse(fs.readFileSync(path.join(__dirname, 'dados/mosaicos.json'), 'utf8'));

function parar(porque) { console.error('NÃO PUBLICAR — ' + porque); process.exit(1); }

async function buscar() {
  if (process.env.MOSAICOS) return fs.readFileSync(process.env.MOSAICOS);
  for (let vez = 1; ; vez++) {
    try {
      const r = await fetch(M.url, { signal: AbortSignal.timeout(120000) });
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return Buffer.from(await r.arrayBuffer());
    } catch (e) {
      if (vez === 4) parar('não consegui descarregar os mosaicos do mapa: ' + e.message);
      console.log(`mosaicos: ${e.message}; tento outra vez (${vez}/3)`);
      await new Promise((ok) => setTimeout(ok, vez * 5000));
    }
  }
}

(async () => {
  if (!fs.existsSync(path.join(SITE, 'index.html'))) parar('não há _site/: correr primeiro o _build/gerar.js');
  const dados = await buscar();
  const sha = crypto.createHash('sha256').update(dados).digest('hex');
  if (sha !== M.sha256) parar(`o arquivo dos mosaicos não é o que se esperava\n   esperado ${M.sha256}\n   recebido ${sha}`);

  const tar = path.join(fs.mkdtempSync(path.join(require('os').tmpdir(), 'mosaicos-')), 'mosaicos.tar.gz');
  fs.writeFileSync(tar, dados);
  try {
    /* Confere-se a lista ANTES de abrir: só /z/x/y.pbf, e mais nada. */
    const nomes = execFileSync('tar', ['-tzf', tar], { encoding: 'utf8', maxBuffer: 1 << 26 }).trim().split('\n');
    const estranho = nomes.find((n) => !/^\d{1,2}\/\d{1,5}\/\d{1,5}\.pbf$/.test(n));
    if (estranho) parar(`o arquivo dos mosaicos traz «${estranho}»`);
    if (nomes.length !== M.ficheiros) parar(`o arquivo tem ${nomes.length} mosaicos e deviam ser ${M.ficheiros}`);
    fs.rmSync(DESTINO, { recursive: true, force: true });
    fs.mkdirSync(DESTINO, { recursive: true });
    execFileSync('tar', ['-xzf', tar, '-C', DESTINO]);
  } finally { fs.rmSync(path.dirname(tar), { recursive: true, force: true }); }

  /* O tecto da Cloudflare: 20 000 ficheiros num site. */
  let total = 0;
  (function andar(d) {
    for (const f of fs.readdirSync(d, { withFileTypes: true })) f.isDirectory() ? andar(path.join(d, f.name)) : total++;
  })(SITE);
  if (total > 19500) parar(`${total} ficheiros no _site/, e a Cloudflare aceita 20 000`);
  console.log(`mosaicos: ${M.ficheiros} em /mosaicos/ (${(dados.length / 1048576).toFixed(0)} MB comprimidos) · _site/ com ${total} ficheiros`);
})();
