# Praiómetro · a app (iPhone e Android)

Expo 58 (React Native 0.88) com expo-router. A marca é a A · Arco (`~/Websites/praiometro-marca/pacote`).

## O que partilha com o site, sem cópias

- `../assets/js/modelo.js`: o modelo que dá a nota. A app carrega-o tal e qual (`src/modelo.ts`).
- `../data/praias.json`: as praias (mais de 1300). A procura (`src/praias.ts`) faz a mesma limpeza que o `app.js`.

O Metro vê essas duas pastas (`metro.config.js`, `watchFolders`). Se o modelo mudar no site, a app muda na
compilação seguinte, e os testes do site (`_source/testar-modelo.js`) cobrem os dois.

## Ecrãs

| Rota | O quê |
|---|---|
| `app/(separadores)/index.tsx` | **Hoje**: o melhor perto de ti (só depois de tocar em «Ver») e as tuas praias, ou cinco para começar |
| `app/(separadores)/regioes.tsx` | **Regiões**: as sete, com o número de praias |
| `app/(separadores)/procurar.tsx` | **Procurar** |
| `app/praia/[id].tsx` | A praia: o mostrador, a manhã e a tarde (com os números), os seis dias, a maré, os avisos |
| `app/regiao/[nome].tsx` | As praias de uma região, de norte para sul |

A chave de uma praia é a coordenada com 4 casas (`idDe`), a mesma dos favoritos do site.

## Correr

- Tipos: `npx tsc --noEmit`
- iPhone (simulador, código de produção): `CI=1 npx expo prebuild --platform ios --no-install`, `cd ios && LANG=en_US.UTF-8 pod install`,
  depois `npx expo run:ios --configuration Release --no-bundler --device <UDID>`.
- Web (para fotografar os ecrãs): `npx expo export --platform web --output-dir dist`.
- Este Mac não tem Android SDK: o Android compila-se no EAS.

## Nomes

O `name` vai em ASCII («Praiometro»), porque o EAS não encontra o alvo do Xcode com o «ó». O nome a sério está em
`ios.infoPlist` (CFBundleDisplayName e CFBundleName), em `locales/pt.json` e no plugin `plugins/nome-android.js`.

## Antes das lojas

- Compilações EAS (`eas build`) com a conta `renatovalente5`, e as contas da App Store e do Google Play.
- Capturas com a app verdadeira, descrição, e a política de privacidade da app: a previsão é pedida à Open-Meteo
  com as coordenadas das praias (e o IP de quem usa); a localização não sai do telemóvel.
- Google Play: uma app nova precisa de 12 testadores durante 14 dias.
- A licença gratuita da Open-Meteo só serve para uso não comercial: a app tem de ser gratuita e sem anúncios.
