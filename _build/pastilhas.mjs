// As pastilhas do mapa em «sprite», para o motor da app (que não aceita canvas): as mesmas do assets/js/mapa.js.
import { createRequire } from 'node:module';
import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
const { chromium } = createRequire(path.join(process.env.PLAYWRIGHT || path.dirname(fileURLToPath(import.meta.url)), 'x.js'))('playwright');
const raiz = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'), saida = path.join(raiz, 'assets/mapa/pastilhas');
fs.mkdirSync(saida, { recursive: true });
const nav = await chromium.launch(), pag = await nav.newPage();
for (const f of ['desenho.js', 'estilo.js']) await pag.addScriptTag({ path: path.join(raiz, 'assets/mapa', f) });
for (const tema of ['claro', 'escuro']) {
  const { url, json } = await pag.evaluate((tema) => {
    const E = window.EstiloMapa, P = E.PASTILHA, t = E.TEMAS[tema], r = P.opcoes.pixelRatio, w = P.largura * r, h = P.altura * r;
    const c = document.createElement('canvas'), x = c.getContext('2d'), json = {};
    c.width = w * 4; c.height = h;
    ['verde', 'amarelo', 'vermelho', 'sem'].forEach((k, i) => {
      const uma = document.createElement('canvas'); uma.width = w; uma.height = h;
      E.pastilha(uma.getContext('2d'), k === 'sem' ? t.vazio : t[k], t.aro);
      x.drawImage(uma, i * w, 0);
      json['pastilha-' + k] = { x: i * w, y: 0, width: w, height: h, ...P.opcoes };
    });
    return { url: c.toDataURL('image/png'), json };
  }, tema);
  const png = Buffer.from(url.split(',')[1], 'base64');
  // O motor pede «@2x» num ecrã denso e o nome simples nos outros: são o mesmo ficheiro, a 3x.
  for (const s of ['', '@2x']) { fs.writeFileSync(path.join(saida, tema + s + '.png'), png); fs.writeFileSync(path.join(saida, tema + s + '.json'), JSON.stringify(json)); }
}
await nav.close();
console.log(fs.readdirSync(saida).map((f) => f + ' ' + fs.statSync(path.join(saida, f)).size).join('\n'));
