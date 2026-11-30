// Capturas do Praiómetro para o Google Play, sem emulador (este Mac não tem o Android SDK): a app web exportada
// (`npx expo export --platform web --output-dir dist`) dentro de uma moldura de Android de 412 dp → 1080×1920: a barra de
// estado por cima (32 dp), a app no meio e a pega do gesto por baixo (24 dp). A app fica num iframe com o tamanho da zona
// segura, porque a versão web não lê o env(safe-area-inset-*) — num telemóvel ela desce o conteúdo esses mesmos dp. Na
// app a barra de baixo (Capsula) é igual em todo o lado, por isso a web mostra o que o Android mostra. A previsão é a
// VERDADEIRA (Open-Meteo, na hora); a localização fica na Ponta do Sol (Madeira) e as praias guardadas são uma lista de
// exemplo, só neste browser.
// Uso: node movel/loja/capturas-android.mjs [pasta-de-saida]   (por omissão movel/loja/capturas/android)
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { existsSync, mkdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
const { chromium } = createRequire('/Users/renatovalente/Websites/carimbo/package.json')('playwright');
const sharp = createRequire('/Users/renatovalente/Websites/nunos-lab/package.json')('sharp');

const AQUI = dirname(fileURLToPath(import.meta.url));
const DIST = join(AQUI, '..', 'dist');
const saida = process.argv[2] ?? join(AQUI, 'capturas', 'android');
mkdirSync(saida, { recursive: true });

const LARGURA = 412;
const ESCALA = 1080 / LARGURA;
const ALTURA = 733;
const CIMA = 32;
const BAIXO = 24;
const FUNDO = '#F3F7FA'; // o fundo da app (Espuma), por trás da barra de estado
const TINTA = '#1b1b1f';

// A moldura: barra de estado, a app num iframe do tamanho da zona segura, e a pega do gesto.
const moldura = (u) => `<!doctype html><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Roboto:wght@500&display=block">
<style>html,body{margin:0;background:${FUNDO};overflow:hidden}
#barra{height:${CIMA}px;display:flex;align-items:center;justify-content:space-between;padding:2px 20px 0 24px;box-sizing:border-box;color:${TINTA};font:500 14px/1 Roboto,sans-serif;letter-spacing:.15px}
#barra span{display:flex;gap:5px;align-items:center}
iframe{display:block;border:0;width:${LARGURA}px;height:${ALTURA - CIMA - BAIXO}px}
#pega{height:${BAIXO}px;display:flex;align-items:center;justify-content:center}
#pega i{display:block;width:108px;height:4px;border-radius:2px;background:rgba(27,27,31,.55)}</style>
<div id="barra"><b style="font-weight:500">12:00</b><span>
<svg width="17" height="17" viewBox="0 0 24 24" fill="${TINTA}"><path d="M12.01 21.49L23.64 7c-.45-.34-4.93-4-11.64-4C5.28 3 .81 6.66.36 7l11.63 14.49.01.01.01-.01z"/></svg>
<svg width="15" height="15" viewBox="0 0 24 24" fill="${TINTA}"><path d="M2 22h20V2z"/></svg>
<svg width="17" height="17" viewBox="0 0 24 24" fill="${TINTA}"><path d="M15.67 4H14V2h-4v2H8.33C7.6 4 7 4.6 7 5.33v15.33C7 21.4 7.6 22 8.33 22h7.33c.74 0 1.34-.6 1.34-1.33V5.33C17 4.6 16.4 4 15.67 4z"/></svg>
</span></div>
<iframe src="${u}" allow="geolocation"></iframe>
<div id="pega"><i></i></div>`;

// ——— o servidor: os ficheiros do dist, a moldura, e o index.html para qualquer rota (a app é de uma página só)
const TIPOS = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png',
  '.ttf': 'font/ttf', '.svg': 'image/svg+xml', '.ico': 'image/x-icon' };
const servidor = createServer((pedido, resposta) => {
  const url = new URL(pedido.url, 'http://x');
  if (url.pathname === '/__moldura') {
    resposta.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    resposta.end(moldura(url.searchParams.get('u')));
    return;
  }
  let f = join(DIST, decodeURIComponent(url.pathname));
  if (!f.startsWith(DIST) || !existsSync(f) || statSync(f).isDirectory()) f = join(DIST, 'index.html');
  resposta.writeHead(200, { 'Content-Type': TIPOS[extname(f)] ?? 'application/octet-stream' });
  resposta.end(readFileSync(f));
}).listen(0);
const APP = `http://127.0.0.1:${servidor.address().port}`;

const AQUI_NA_MADEIRA = { latitude: 32.6809, longitude: -17.1017 }; // Ponta do Sol
const GUARDADAS = ['32.6795,-17.1053', '32.6393,-16.9514', '33.0246,-16.3796', '37.0752,-8.1323', '37.1157,-8.5362', '38.6793,-9.3361'];
const PONTA_DO_SOL = '32.6795,-17.1053';

const browser = await chromium.launch();
const context = await browser.newContext({
  viewport: { width: LARGURA, height: ALTURA },
  deviceScaleFactor: ESCALA,
  isMobile: true,
  hasTouch: true,
  userAgent: 'Mozilla/5.0 (Linux; Android 15; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0.0.0 Mobile Safari/537.36',
  locale: 'pt-PT',
  timezoneId: 'Europe/Lisbon',
  colorScheme: 'light',
  reducedMotion: 'reduce',
  geolocation: AQUI_NA_MADEIRA,
  permissions: ['geolocation'],
});
await context.addInitScript((ids) => { localStorage.setItem('pm:favoritos', JSON.stringify(ids)); }, GUARDADAS);
const page = await context.newPage();

const app = () => page.frames().find((f) => f !== page.mainFrame());
const rolar = (dp) => app().evaluate((dp) => {
  // A página rola num div (react-native-web): o que tem mais para rolar.
  const rolaveis = [...document.querySelectorAll('div')].filter((el) => {
    const o = getComputedStyle(el).overflowY;
    return (o === 'auto' || o === 'scroll') && el.scrollHeight > el.clientHeight + 10;
  });
  rolaveis.sort((a, b) => b.scrollHeight - b.clientHeight - (a.scrollHeight - a.clientHeight));
  if (rolaveis[0]) rolaveis[0].scrollTop = dp;
}, dp);

async function captura(nome, { caminho, antes, espera = 6000, rolarAte = 0 }) {
  await page.goto(`${APP}/__moldura?u=${encodeURIComponent(caminho)}`, { waitUntil: 'networkidle' });
  await page.evaluate(() => document.fonts.ready);
  if (antes) await antes();
  await page.waitForTimeout(espera);
  if (rolarAte) { await rolar(rolarAte); await page.waitForTimeout(900); }
  const ficheiro = join(saida, `${nome}.png`);
  const png = await page.screenshot();
  await sharp(png).extract({ left: 0, top: 0, width: 1080, height: 1920 }).png().toFile(ficheiro);
  console.log(ficheiro);
}

await captura('1-hoje', { caminho: '/', espera: 9000 });
await captura('2-praia', { caminho: '/praia/' + encodeURIComponent(PONTA_DO_SOL), espera: 8000 });
await captura('3-dias', { caminho: '/praia/' + encodeURIComponent(PONTA_DO_SOL), espera: 8000, rolarAte: Number(process.env.ROLAR_DIAS ?? 520) });
await captura('4-regioes', { caminho: '/regioes', espera: 2500 });
await captura('5-procurar', {
  caminho: '/procurar',
  espera: 5000,
  antes: async () => {
    await page.waitForTimeout(1500);
    const campo = app().locator('input').first();
    await campo.click();
    await campo.fill('nazaré');
    await campo.blur();
  },
});

await browser.close();
servidor.close();
