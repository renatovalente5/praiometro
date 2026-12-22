/* As terras do mapa: a sede de cada concelho com praias, com o lado para onde
   vai o nome. Uma vez por cada base nova do mapa (_build/MOSAICOS.md):

     node _build/terras.mjs <z13.pmtiles>     → assets/mapa/terras.json

   Os nomes dos mosaicos não chegavam: na costa, a terra está debaixo das
   pastilhas e o nome desistia; e, pelo tamanho, aparecia Queluz e não Cascais.
   Aqui o nome fica do lado contrário ao das praias: para dentro da terra.
   Precisa do tippecanoe-decode (brew install tippecanoe). */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const raiz = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const base = process.argv[2];
if (!base) { console.error('falta o ficheiro .pmtiles'); process.exit(1); }
const praias = JSON.parse(fs.readFileSync(path.join(raiz, 'data/praias.json'), 'utf8'));

const lugares = [];
(function anda(x) {
  if (x.type === 'Feature') { if (x.geometry.type === 'Point') lugares.push([x.properties, x.geometry.coordinates]); } else (x.features || []).forEach(anda);
})(JSON.parse(execFileSync('tippecanoe-decode', ['-Z', '10', '-z', '10', '-l', 'places', base], { maxBuffer: 1 << 28, stdio: ['ignore', 'pipe', 'ignore'] })));

/* O que o OpenStreetMap escreve de outra maneira, ou não tem como lugar. */
const OUTRO = { 'Porto Santo': 'Vila Baleira', 'Calheta de S. Jorge': 'Calheta', 'Corvo': 'Vila do Corvo' };
const A_MAO = { 'Vila Nova de Gaia': [-8.6118, 41.1239, 7], 'Vale de Cambra': [-8.3955, 40.8486, 5] };
const MOSTRA = { 'Calheta de S. Jorge': 'Calheta' };
/* Onde as contas punham o nome no mar, na outra margem do rio ou em Espanha. À
   beira da fronteira contam os três cantos do lado, porque o nome salta para o
   que estiver livre: Alcoutim e Monção liam-se sempre do lado de lá. */
const LADO = { 'Almada': 's', 'Cascais': 'n', 'Lajes do Pico': 'n', 'Nordeste': 'o', 'Ribeira Grande': 's', 'Ribeira Brava': 'n',
  'Santa Cruz das Flores': 'o', 'Caminha': 's', 'Vila Nova de Cerveira': 'e', 'Monção': 's', 'Miranda do Douro': 'o',
  'Alcoutim': 'o', 'Castro Marim': 'o', 'Vila Real de Santo António': 'o' };

const limpo = (s) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const porNome = new Map();
for (const [q, c] of lugares) { const k = limpo(q.name || ''); if (!porNome.has(k)) porNome.set(k, []); porNome.get(k).push([q, c]); }
const km = (a, b) => [(b[0] - a[0]) * 111.32 * Math.cos((a[1] * Math.PI) / 180), (b[1] - a[1]) * 110.57];

const concelhos = new Map();
for (const p of praias) if (p.c) { const k = p.c + '|' + p.r; if (!concelhos.has(k)) concelhos.set(k, []); concelhos.get(k).push(p); }

const saida = [], falta = [];
for (const [k, ps] of concelhos) {
  const nome = k.split('|')[0], mar = ps.filter((p) => p.m), suas = mar.length ? mar : ps;
  const meio = [suas.reduce((s, p) => s + p.lo, 0) / suas.length, suas.reduce((s, p) => s + p.la, 0) / suas.length];
  const longe = (c) => Math.hypot(...km(meio, c));
  const achado = (porNome.get(limpo(OUTRO[nome] || nome)) || []).sort((a, b) => longe(a[1]) - longe(b[1]))[0];
  const onde = A_MAO[nome] || (achado && longe(achado[1]) < 45 && [...achado[1], achado[0].population_rank]);
  if (!onde) { falta.push(k); continue; }
  /* O lado: para longe das praias à volta (as de mar, se as houver), pesadas pela distância. */
  let x = 0, y = 0, perto = Infinity;
  for (const p of praias) {
    if (mar.length ? !p.m : p.m) continue;
    const [dx, dy] = km([p.lo, p.la], onde), d = Math.hypot(dx, dy);
    if (d > 15) continue;
    perto = Math.min(perto, d);
    x += dx / Math.max(d, .3) ** 2; y += dy / Math.max(d, .3) ** 2;
  }
  const lado = LADO[nome] || (perto > 4 ? '' : Math.abs(x) > Math.abs(y) ? (x > 0 ? 'e' : 'o') : (y > 0 ? 'n' : 's'));
  saida.push([MOSTRA[nome] || nome.replace(/ À /g, ' à ').replace(/-([a-z])(?=[a-z]*$)/, (t, l) => '-' + l.toUpperCase()).replace(/-(O|A)-/g, (t) => t.toLowerCase()),
    +onde[0].toFixed(4), +onde[1].toFixed(4), lado, mar.length ? 1 : 0, onde[2] || 0]);
}
saida.sort((a, b) => b[4] - a[4] || a[0].localeCompare(b[0], 'pt'));
fs.writeFileSync(path.join(raiz, 'assets/mapa/terras.json'), '[\n' + saida.map((l) => JSON.stringify(l)).join(',\n') + '\n]\n');

/* Confere a fronteira: o meio do nome, em cada canto do lado dele, com o zoom em 10. */
const raia = JSON.parse(fs.readFileSync(path.join(raiz, 'assets/mapa/espanha.json'), 'utf8'));
const aneis = [raia.geometry || raia].flatMap((g) => (g.type === 'Polygon' ? [g.coordinates] : g.coordinates)).map((p) => p[0]);
const la = (x, y) => aneis.some((r) => r.reduce((d, [a, b], i) => { const [c, e] = r[(i || r.length) - 1]; return (b > y) !== (e > y) && x < ((c - a) * (y - b)) / (e - b) + a ? !d : d; }, false));
const CANTOS = { n: [[0, 1], [-1, 1], [1, 1]], s: [[0, -1], [-1, -1], [1, -1]], e: [[1, 0], [1, 1], [1, -1]], o: [[-1, 0], [-1, 1], [-1, -1]], '': [[0, 0], [0, 1], [0, -1], [1, 0], [-1, 0]] };
const fora = saida.filter(([nome, x, y, lado]) => CANTOS[lado].some(([i, j]) => {
  const r = i && j ? 19 : 27, meio = Math.min(nome.length * 7, 92) / 2, grau = (512 * 2 ** 10) / 360;
  return la(x + (i * (r + meio)) / grau, y + (j * (r + 14) * Math.cos((y * Math.PI) / 180)) / grau);
}));
if (fora.length) console.warn('ATENÇÃO, estes nomes podem ler-se em Espanha (ver LADO): ' + fora.map((l) => l[0]).join(', '));
console.log(saida.length + ' terras, ' + saida.filter((l) => l[4]).length + ' com mar' + (falta.length ? '; sem lugar: ' + falta.join(', ') : ''));
