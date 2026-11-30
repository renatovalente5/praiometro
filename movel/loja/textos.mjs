// Os textos das duas lojas (App Store e Google Play), em pt-PT. Um sítio só, para as duas fichas dizerem o mesmo.
const descricao = `Vale a pena ir à praia hoje? O Praiómetro junta o sol, o calor, o vento, a água e a chuva numa nota de 0 a 100 e numa palavra: Dia de praia, Assim-assim ou Hoje não.

Para mais de 1300 praias de Portugal, de mar e de rio, do Minho ao Algarve, nos Açores e na Madeira.

• A melhor praia perto de ti, e as tuas praias numa lista só.
• Manhã e tarde: quando uma é melhor do que a outra, diz qual.
• Os próximos seis dias, para escolheres o dia antes de fazeres planos.
• O que está por trás da nota: o céu, a temperatura do ar e da água, o vento e as rajadas, as ondas e a chuva.
• A maré do dia.
• Avisos claros quando há perigo, como trovoada ou mar muito cavado.
• Todas as praias por região, ou pelo nome.

Grátis, sem anúncios e sem conta. A localização só é usada se pedires as praias perto de ti, e não sai do telemóvel.

O Praiómetro diz se vale a pena ir, não se o mar está seguro. Na praia, manda a bandeira do nadador-salvador.

Previsão da Open-Meteo, com dados marinhos do DWD. Praias do OpenStreetMap e da Agência Portuguesa do Ambiente.`;

export const TEXTOS = {
  nome: 'Praiómetro',
  subtitulo: 'Vale a pena ir à praia hoje?',
  // App Store: até 170; Google Play (descrição breve): até 80
  promocional: 'Uma nota de 0 a 100 para cada praia de Portugal, de manhã e à tarde, para hoje e para os próximos seis dias.',
  breve: 'Vale a pena ir à praia hoje? Uma nota de 0 a 100 para cada praia de Portugal.',
  // App Store: até 100, sem repetir o nome nem o subtítulo
  palavras: 'tempo,meteorologia,previsão,ondas,mar,vento,maré,água,sol,costa,fluvial,algarve,madeira,açores',
  descricao,
};
