-- A conta do Praiómetro: quem entrou, as sessões abertas e as praias guardadas.
--
-- Guarda-se o MÍNIMO. De quem entra fica só o identificador que o Google ou a
-- Apple dão (`sub`); o nome e o email que o Google põe no token voltam para o
-- browser, para o menu da conta, e não chegam aqui. Das sessões fica só o
-- resumo SHA-256 do código: o código em si só existe no browser de quem entrou.

CREATE TABLE utilizadores (
  -- Ao acaso (crypto.randomUUID) e nunca reaproveitado: um id que passa de uma
  -- conta apagada para a seguinte leva consigo tudo o que estiver fora da base.
  id TEXT PRIMARY KEY,
  fornecedor TEXT NOT NULL CHECK (fornecedor IN ('google', 'apple')),
  sub TEXT NOT NULL,
  criado_em TEXT NOT NULL,
  UNIQUE (fornecedor, sub)
);

CREATE TABLE sessoes (
  resumo TEXT PRIMARY KEY,
  utilizador TEXT NOT NULL REFERENCES utilizadores (id) ON DELETE CASCADE,
  criada INTEGER NOT NULL,
  usada INTEGER NOT NULL
);
CREATE INDEX sessoes_por_utilizador ON sessoes (utilizador);

CREATE TABLE favoritos (
  utilizador TEXT NOT NULL REFERENCES utilizadores (id) ON DELETE CASCADE,
  praia_id TEXT NOT NULL,
  nome TEXT NOT NULL DEFAULT '',
  criado_em TEXT NOT NULL,
  PRIMARY KEY (utilizador, praia_id)
);

-- Cada id_token só serve UMA vez: guarda-se o resumo dele até expirar. Quem
-- apanhasse um token (e o nonce, que vai lá dentro) não abria outra sessão.
CREATE TABLE entradas_usadas (
  resumo TEXT PRIMARY KEY,
  expira INTEGER NOT NULL
);
