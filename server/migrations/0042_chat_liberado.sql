-- Chat liberado pelo dono: a conta escreve no chat global mesmo sem Discord/Google vinculado.
ALTER TABLE players ADD COLUMN chat_free INTEGER NOT NULL DEFAULT 0;
