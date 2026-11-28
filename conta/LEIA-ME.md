# A conta do Praiómetro

Um Worker da Cloudflare (`praiometro-conta`) e uma base D1 (`praiometro`, criada com
`--jurisdiction eu`): entrar com a Apple ou com o Google, e as praias guardadas na conta.
Substituiu o Supabase a 28 nov 2026. Publica-se à parte do site, que é o GitHub Pages.

- Endereço: https://praiometro-conta.renato-lima-valente-dcb.workers.dev (está no `assets/js/conta.js`).
- Sem segredos: o site recebe do Google (`response_type=id_token`) um id_token no fragmento do
  endereço. À Apple pede-se o email (`scope=email`), e com scope ela só responde por POST
  (`response_mode=form_post`): a resposta vem a `POST /entrar/apple`, que a devolve a
  `https://praiometro.pt/` (var `SITE`) com o state e o id_token no fragmento, sem a abrir. Daí
  em diante é igual para os dois: o site manda o id_token a `/entrar`, e o Worker confere a
  assinatura com as chaves públicas deles. Não há `client_secret` nem chave `.p8`.
- Guarda só o `sub` do Google ou da Apple, as praias (até 15) e o resumo SHA-256 de cada sessão.
  O email (e o nome, só do Google) volta para o browser e não fica na base.

## Onde está registado o regresso a `https://praiometro.pt/`

- Google Cloud, projecto `praiometro-516111` (conta renato.lima.valente@gmail.com), ecrã de
  consentimento «Praiómetro» publicado (externo, sem logótipo, para não precisar de verificação),
  cliente «Praiómetro (site)»: regressos `https://praiometro.pt/` e `http://localhost:4182/`.
- Apple Developer (equipa 6M2QCLR98V): App ID `pt.praiometro.app` com «Sign In with Apple», e o
  Services ID `pt.praiometro.site`, com os domínios `praiometro.pt` e
  `praiometro-conta.renato-lima-valente-dcb.workers.dev` e os Return URLs `https://praiometro.pt/`
  (o fluxo antigo, sem email) e `https://praiometro-conta.renato-lima-valente-dcb.workers.dev/entrar/apple`.
  Uma mudança aqui leva uns minutos a chegar: logo a seguir a Apple responde «Invalid web redirect url».
  A Apple não aceita `localhost`: a entrada com a Apple só se prova em praiometro.pt.
- Quem já tinha autorizado o Praiómetro na Apple SEM o email pode não o receber agora: a Apple
  não volta a perguntar. Resolve-se em Definições → Apple ID → Iniciar sessão com a Apple →
  Praiometro → Deixar de usar, e entrar outra vez (o `sub` é o mesmo: a conta e as praias ficam).

## Testar e publicar

```
cd conta
npm install
npm run testar      # wrangler dev com uma base nova e uma chave de ensaio: 55 verificações
npm run publicar    # migrações na base remota e deploy
```

O modo de ensaio (`ENSAIO=1` e `ENSAIO_CHAVES` no `.dev.vars`, que não vai para o git) só aceita a
chave de ensaio em pedidos a localhost. No site, `localStorage['pm:api']` muda o endereço da conta,
mas só em localhost/127.0.0.1 — é assim que a bateria (`_source/verificar.py`, secção 5) aponta a
conta para uma porta morta.
