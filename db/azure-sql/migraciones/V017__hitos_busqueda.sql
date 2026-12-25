-- Búsqueda de hitos por inicio de palabra, con índice propio mantenido al guardar (como en la bitácora, V014).
CREATE TABLE apih.hitos_palabras (
  palabra nvarchar(60)  COLLATE Latin1_General_BIN2 NOT NULL,
  id      nvarchar(100) COLLATE Latin1_General_BIN2 NOT NULL,
  CONSTRAINT pk_hitos_palabras PRIMARY KEY (palabra, id)
);
CREATE INDEX ix_hitos_palabras_id ON apih.hitos_palabras (id, palabra);
GO
CREATE OR ALTER TRIGGER apih.tr_hitos_palabras ON apih.hitos AFTER INSERT, DELETE AS
BEGIN
  SET NOCOUNT ON;
  DELETE p FROM apih.hitos_palabras p JOIN deleted d ON d.id = p.id;
  INSERT INTO apih.hitos_palabras (palabra, id)
  SELECT w.palabra, i.id FROM inserted i CROSS APPLY apih.palabras(i.nombre) w;
END
GO
-- hitos que ya existían
INSERT INTO apih.hitos_palabras (palabra, id)
SELECT w.palabra, h.id FROM apih.hitos h CROSS APPLY apih.palabras(h.nombre) w;
