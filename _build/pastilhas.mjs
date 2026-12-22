// As pastilhas do mapa em «sprite», para o motor da app (que não aceita canvas): as mesmas do assets/js/mapa.js.
import { createRequire } from 'node:module';
import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
const { chromium } = createRequire(path.join(process.env.PLAYWRIGHT || path.dirname(fileURLToPath(import.meta.url)), 'x.js'))('playwright');
const raiz = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'), saida = path.join(raiz, 'assets/mapa/pastilhas');
fs.mkdirSync(saida, { recursive: true });
globalThis.window = globalThis;
await import(path.join(raiz, 'assets/mapa/desenho.js')); await import(path.join(raiz, 'assets/mapa/estilo.js'));
const nav = await chromium.launch(), pag = await nav.newPage();
for (const tema of ['claro', 'escuro']) {
  const t = globalThis.EstiloMapa.TEMAS[tema], cores = ['verde', 'amarelo', 'vermelho', 'sem'].map((k) => k === 'sem' ? t.vazio : t[k]);
  const url = await pag.evaluate(({ cores, aro }) => {
    const r = 3, c = document.createElement('canvas'), x = c.getContext('2d');
    c.width = 40 * r * 4; c.height = 32 * r; x.scale(r, r);
    cores.forEach((cor, i) => {
      const k = i * 40;
      x.save(); x.beginPath(); x.rect(k, 0, 40, 32); x.clip();
      x.shadowColor = 'rgba(6,30,46,.32)'; x.shadowBlur = 5 * r; x.shadowOffsetY = 1.5 * r;
      x.fillStyle = aro; x.beginPath(); x.roundRect(k + 3, 3, 34, 25, 12.5); x.fill();
      x.shadowColor = 'transparent';
      x.fillStyle = cor; x.beginPath(); x.roundRect(k + 5, 5, 30, 21, 10.5); x.fill();
      x.restore();
    });
    return c.toDataURL('image/png');
  }, { cores, aro: t.aro });
  const png = Buffer.from(url.split(',')[1], 'base64'), json = {};
  ['verde', 'amarelo', 'vermelho', 'sem'].forEach((k, i) => {
    json['pastilha-' + k] = { x: i * 120, y: 0, width: 120, height: 96, pixelRatio: 3, stretchX: [[57, 63]], stretchY: [[45, 48]], content: [33, 15, 87, 78] };
  });
  // O motor pede «@2x» num ecrã denso e o nome simples nos outros: são o mesmo ficheiro, a 3x.
  for (const s of ['', '@2x']) { fs.writeFileSync(path.join(saida, tema + s + '.png'), png); fs.writeFileSync(path.join(saida, tema + s + '.json'), JSON.stringify(json)); }
}
await nav.close();
console.log(fs.readdirSync(saida).map((f) => f + ' ' + fs.statSync(path.join(saida, f)).size).join('\n'));
