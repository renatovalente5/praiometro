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
