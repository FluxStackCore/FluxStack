-- Quando a pessoa confirmou o e-mail da conta. NULL: ainda não. As contas de antes começam sem confirmar.
ALTER TABLE users ADD COLUMN email_verified_at TEXT;
