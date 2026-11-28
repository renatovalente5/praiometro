# A conta do Praiómetro

Um Worker da Cloudflare (`praiometro-conta`) e uma base D1 (`praiometro`, criada com
`--jurisdiction eu`): entrar com a Apple ou com o Google, e as praias guardadas na conta.
Substituiu o Supabase a 28 nov 2026. Publica-se à parte do site, que é o GitHub Pages.

- Endereço: https://praiometro-conta.renato-lima-valente-dcb.workers.dev (está no `assets/js/conta.js`).
- Sem segredos: o site recebe do Google (`response_type=id_token`) ou da Apple (`code id_token`,
  sem scope, `response_mode=fragment`) um id_token no fragmento do endereço, e o Worker confere a
  assinatura com as chaves públicas deles. Não há `client_secret` nem chave `.p8`.
- Guarda só o `sub` do Google ou da Apple, as praias (até 15) e o resumo SHA-256 de cada sessão.

## Onde está registado o regresso a `https://praiometro.pt/`

- Google Cloud, projecto `praiometro-516111` (conta renato.lima.valente@gmail.com), ecrã de
  consentimento «Praiómetro» publicado (externo, sem logótipo, para não precisar de verificação),
  cliente «Praiómetro (site)»: regressos `https://praiometro.pt/` e `http://localhost:4182/`.
- Apple Developer (equipa 6M2QCLR98V): App ID `pt.praiometro.app` com «Sign In with Apple», e o
  Services ID `pt.praiometro.site` (domínio `praiometro.pt`, Return URL `https://praiometro.pt/`).
  A Apple não aceita `localhost`: a entrada com a Apple só se prova em praiometro.pt.

## Testar e publicar

```
cd conta
npm install
npm run testar      # wrangler dev com uma base nova e uma chave de ensaio: 46 verificações
npm run publicar    # migrações na base remota e deploy
```

O modo de ensaio (`ENSAIO=1` e `ENSAIO_CHAVES` no `.dev.vars`, que não vai para o git) só aceita a
chave de ensaio em pedidos a localhost. No site, `localStorage['pm:api']` muda o endereço da conta,
mas só em localhost/127.0.0.1 — é assim que a bateria (`_source/verificar.py`, secção 5) aponta a
conta para uma porta morta.
