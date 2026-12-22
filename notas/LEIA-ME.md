# As notas de todas as praias

Worker da Cloudflare (`praiometro-notas`) que, quatro vezes por dia, pede a previsão à Open-Meteo, faz as contas com o
**mesmo** `assets/js/modelo.js` do site e guarda um ficheiro só. O site e a app leem-no em
`https://praiometro.pt/notas.json`: é o que pinta o mapa e as listas sem cada pessoa ter de pedir centenas de previsões.

- **Quando:** turnos às 05, 09, 14 e 19 h UTC; o relógio bate de hora a hora e repete um turno que tenha falhado.
- **Quanto gasta:** ~680 pontos (praias a menos de ~2 km partilham a previsão), ~2000 chamadas por turno, dentro da
  quota grátis (600/min, 5000/h, 10 000/dia).
- **Se falhar:** fica no ar o ficheiro anterior, com a hora a que foi feito. O site aceita-o até ficar velho e, sem ele,
  pede ele próprio uma amostra das praias. O Worker pode desaparecer que o site continua a funcionar.
- **Estado:** `https://praiometro.pt/notas/estado.json`.

```bash
cd notas
node testar.mjs                                  # as contas e os turnos, com a Open-Meteo a fingir
npx wrangler deploy --config wrangler.jsonc      # publicar (não vai com o site)
```

Não guarda nada de quem pede: os registos de cada pedido estão desligados no `wrangler.jsonc`.
