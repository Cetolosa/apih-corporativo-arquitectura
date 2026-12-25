-- Buscador de iniciativas para los filtros: por inicio de palabra del código o del título, con índice propio mantenido al guardar (como V017).
CREATE TABLE apih.iniciativas_palabras (
  palabra nvarchar(60)  COLLATE Latin1_General_BIN2 NOT NULL,
  id      nvarchar(100) COLLATE Latin1_General_BIN2 NOT NULL,
  CONSTRAINT pk_iniciativas_palabras PRIMARY KEY (palabra, id)
);
CREATE INDEX ix_iniciativas_palabras_id ON apih.iniciativas_palabras (id, palabra);
GO
CREATE OR ALTER TRIGGER apih.tr_iniciativas_palabras ON apih.iniciativas AFTER INSERT, DELETE AS
BEGIN
  SET NOCOUNT ON;
  DELETE p FROM apih.iniciativas_palabras p JOIN deleted d ON d.id = p.id;
  INSERT INTO apih.iniciativas_palabras (palabra, id)
  SELECT w.palabra, i.id FROM inserted i CROSS APPLY apih.palabras(CONCAT(i.id, N' ', i.titulo)) w;
END
GO
-- iniciativas que ya existían
INSERT INTO apih.iniciativas_palabras (palabra, id)
SELECT w.palabra, i.id FROM apih.iniciativas i CROSS APPLY apih.palabras(CONCAT(i.id, N' ', i.titulo)) w;
