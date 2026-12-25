-- Búsqueda de la bitácora por inicio de palabra, con índice propio que se actualiza al guardar.
CREATE OR ALTER FUNCTION apih.palabras (@t nvarchar(max)) RETURNS TABLE AS RETURN
  SELECT DISTINCT CAST(LEFT(s.value, 60) AS nvarchar(60)) COLLATE Latin1_General_BIN2 AS palabra
  FROM (SELECT CONCAT(N'.,;:!?¡¿()[]{}<>"''«»“”‘’/\|+=*%$#@&^~`-_—–·…', NCHAR(9), NCHAR(10), NCHAR(13), NCHAR(160)) AS c) x
  CROSS APPLY STRING_SPLIT(TRANSLATE(LOWER(@t), x.c, REPLICATE(N' ', DATALENGTH(x.c) / 2)), N' ') s
  WHERE s.value <> N'';
GO
CREATE TABLE apih.bitacora_palabras (
  palabra     nvarchar(60)  COLLATE Latin1_General_BIN2 NOT NULL,
  clave       nvarchar(150) COLLATE Latin1_General_BIN2 NOT NULL,
  solo_montos bit NOT NULL,   -- la palabra solo está en un monto: no se busca para quien no los ve
  CONSTRAINT pk_bitacora_palabras PRIMARY KEY (palabra, clave)
);
CREATE INDEX ix_bitacora_palabras_clave ON apih.bitacora_palabras (clave, palabra) INCLUDE (solo_montos);
GO
CREATE OR ALTER TRIGGER apih.tr_bitacora_palabras ON apih.bitacora AFTER INSERT, UPDATE, DELETE AS
BEGIN
  SET NOCOUNT ON;
  IF EXISTS (SELECT 1 FROM inserted) AND EXISTS (SELECT 1 FROM deleted)
     AND NOT (UPDATE(texto) OR UPDATE(texto_pub) OR UPDATE(autor) OR UPDATE(tema) OR UPDATE(ts)) RETURN;
  DELETE p FROM apih.bitacora_palabras p JOIN deleted d ON d.clave = p.clave;
  INSERT INTO apih.bitacora_palabras (palabra, clave, solo_montos)
  SELECT w.palabra, i.clave, MIN(w.solo)
  FROM inserted i CROSS APPLY (
    SELECT palabra, 1 AS solo FROM apih.palabras(i.texto)
    UNION ALL SELECT palabra, 0 FROM apih.palabras(CONCAT(i.texto_pub, N' ', i.autor, N' ', i.tema COLLATE DATABASE_DEFAULT))
  ) w
  GROUP BY w.palabra, i.clave;
END
GO
-- entradas que ya existían
INSERT INTO apih.bitacora_palabras (palabra, clave, solo_montos)
SELECT w.palabra, i.clave, MIN(w.solo)
FROM apih.bitacora i CROSS APPLY (
  SELECT palabra, 1 AS solo FROM apih.palabras(i.texto)
  UNION ALL SELECT palabra, 0 FROM apih.palabras(CONCAT(i.texto_pub, N' ', i.autor, N' ', i.tema COLLATE DATABASE_DEFAULT))
) w
GROUP BY w.palabra, i.clave;
