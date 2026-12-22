# Os mosaicos do mapa

O mapa do site e da app é nosso: 12 179 mosaicos vetoriais (`/mosaicos/{z}/{x}/{y}.pbf`, zoom 0 a 13), tirados do
OpenStreetMap pelo Protomaps e emagrecidos para o que o mapa desenha (terra, água, areia, mata, casario, estradas e
nomes). Assim quem abre o mapa só fala com o praiometro.pt.

Vivem num só arquivo, numa Release deste repositório; o `_build/mosaicos.js` junta-os ao `_site/` na publicação e
confere a impressão digital que está em `_build/dados/mosaicos.json`. O © OpenStreetMap no canto do mapa é obrigatório
(licença ODbL).

## Refazer (uma ou duas vezes por ano chega)

Precisa de `pmtiles` e `tippecanoe` (`brew install pmtiles tippecanoe`) e de ~300 MB livres. Trocar a data pela de um
dia recente (`https://maps.protomaps.com/builds/`).

```bash
D=20261221; R=_build/dados
pmtiles extract https://build.protomaps.com/$D.pmtiles baixo.pmtiles --bbox=-32.5,31.5,3,47 --maxzoom=7
pmtiles extract https://build.protomaps.com/$D.pmtiles alto13.pmtiles --region=$R/mosaicos-regiao.geojson --minzoom=8 --maxzoom=13
for q in "z7 baixo" "z13 alto13"; do set -- ${=q}
  tile-join -f -pk -o $1.pmtiles -l earth -l water -l landuse -l roads -l places -l boundaries \
    -y kind -y kind_detail -y name -y population_rank -y min_zoom -y capital -J $R/mosaicos-filtro.json $2.pmtiles
done
tile-join -f -pk -pC -e tiles z13.pmtiles z7.pmtiles
(cd tiles && find . -name '*.pbf' | sed 's|^\./||' | LC_ALL=C sort > ../lista.txt)
COPYFILE_DISABLE=1 tar -cf mosaicos.tar --format ustar --uid 0 --gid 0 --uname '' --gname '' -C tiles -T lista.txt
gzip -9 -n mosaicos.tar && shasum -a 256 mosaicos.tar.gz && wc -l < lista.txt
```

Depois: Release nova (`gh release create mosaicos-AAAA-MM mosaicos.tar.gz`), e o endereço, a impressão digital, o
tamanho e o número de ficheiros no `_build/dados/mosaicos.json`. A Release antiga fica, para se poder voltar atrás.

## As letras do mapa da app

O browser desenha os nomes do mapa com a Onest da página. A app não: o motor nativo pede a letra em ficheiros próprios
(`/assets/mapa/letras/{forte,media}/{intervalo}.pbf`, a Onest ExtraBold e a Medium, 560 KB). Só se refazem se a letra
mudar ou se aparecer um nome com caracteres de outro intervalo. Tal como as pastilhas, vão dentro da app (o
`movel/scripts/pecas-do-mapa.cjs` junta-as em cada `npm install`), e o endereço do site é o recurso para quando ela não as
consegue escrever no telemóvel. Numa pasta qualquer, `npm install fontnik` e:

```bash
node letras.mjs saida "forte=$REPO/movel/assets/fonts/Onest-ExtraBold.ttf" "media=$REPO/movel/assets/fonts/Onest-Medium.ttf"
```

com este `letras.mjs`:

```js
import fs from 'node:fs'; import path from 'node:path'; import { createRequire } from 'node:module';
const fontnik = createRequire(import.meta.url)('fontnik');
const [,, pasta, ...pares] = process.argv;
const INTERVALOS = [0, 256, 512, 768, 1536, 7680, 8192].map((a) => [a, a + 255]);
for (const par of pares) {
  const [nome, ttf] = par.split('=');
  const font = fs.readFileSync(ttf);
  fs.mkdirSync(path.join(pasta, nome), { recursive: true });
  for (const [start, end] of INTERVALOS) {
    const pbf = await new Promise((ok, mal) => fontnik.range({ font, start, end }, (e, r) => e ? mal(e) : ok(r)));
    fs.writeFileSync(path.join(pasta, nome, `${start}-${end}.pbf`), pbf);
    console.log(nome, start, end, pbf.length);
  }
}
```

## Os nomes das terras

`assets/mapa/terras.json` tem a sede de cada concelho com praias (210) e o lado para onde vai o nome, sempre para dentro
da terra: na costa, o nome por cima da terra ficava debaixo das pastilhas e desaparecia. Refaz-se com a base nova, ou se
a lista de praias ganhar um concelho:

```bash
node _build/terras.mjs z13.pmtiles
```

Se um nome cair no mar ou na outra margem de um rio, emenda-se no `LADO` do `_build/terras.mjs`.

## As pastilhas do mapa da app

A pastilha da nota está desenhada num só sítio, a função `pastilha()` do `assets/mapa/estilo.js`. O site desenha-a em
canvas ao abrir o mapa; o motor nativo da app não tem canvas e pede-a num «sprite»:
`/assets/mapa/pastilhas/{claro,escuro}[@2x].{png,json}`. São as mesmas, a 3x, com o mesmo sítio por onde esticam ao
levar o nome da praia (`stretchX`, `content`). O `@2x` e o nome simples são o mesmo ficheiro (o motor escolhe pelo ecrã, e
o `pixelRatio` do JSON diz que é a 3x). Só se refazem se mudar a pastilha ou uma cor dos `TEMAS` do `estilo.js`:

```bash
node _build/pastilhas.mjs
```

Precisa do Playwright (`PLAYWRIGHT` com a pasta de um projeto que o tenha, se este não tiver).
