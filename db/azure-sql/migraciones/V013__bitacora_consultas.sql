-- Bitácora: filtro por área y perfiles restringidos a proyectos sin recorrer todas las entradas.
DROP VIEW apih.v_bitacora_resumen;
GO
-- libre = general o de una iniciativa que ya no existe: el filtro por área no la excluye
ALTER TABLE apih.bitacora ADD libre bit NOT NULL CONSTRAINT df_bitacora_libre DEFAULT 1;
GO
CREATE OR ALTER TRIGGER apih.tr_registros_bitacora ON apih.registros AFTER INSERT, UPDATE, DELETE AS
BEGIN
  SET NOCOUNT ON;
  IF NOT EXISTS (SELECT 1 FROM inserted WHERE lista = N'APIH_Bitacora') AND NOT EXISTS (SELECT 1 FROM deleted WHERE lista = N'APIH_Bitacora') RETURN;
  DECLARE @b TABLE (id nvarchar(100) COLLATE Latin1_General_BIN2 PRIMARY KEY);
  INSERT INTO @b SELECT id COLLATE Latin1_General_BIN2 FROM inserted WHERE lista = N'APIH_Bitacora' UNION SELECT id COLLATE Latin1_General_BIN2 FROM deleted WHERE lista = N'APIH_Bitacora';
  DELETE t FROM apih.bitacora t JOIN @b x ON x.id = t.id;
  INSERT INTO apih.bitacora (id, ini, tipo, tema, autor, ts, texto, texto_pub, meta, en_pres, alcance, comun, ficha, libre)
  SELECT x.id, ISNULL(LEFT(j.ini, 100), N''), ISNULL(LEFT(j.tipo, 40), N''), ISNULL(LEFT(j.tema, 120), N''), ISNULL(LEFT(j.autor, 200), N''), ISNULL(LEFT(j.ts, 40), N''), ISNULL(j.texto, N''),
         -- sin marcas de monto el texto se puede buscar tal cual; con ellas lo completa la aplicación al guardar
         CASE WHEN j.texto LIKE N'%resupuesto%' OR j.texto LIKE N'%Costo estimado%' THEN NULL ELSE ISNULL(j.texto, N'') END,
         j.meta, CASE WHEN j.inPres = N'false' THEN 0 ELSE 1 END,
         ISNULL((SELECT LEFT(STRING_AGG(CAST(TRIM(s.value) AS nvarchar(max)), N',') WITHIN GROUP (ORDER BY TRIM(s.value)), 200) FROM STRING_SPLIT(ISNULL(r.area, N''), N',') s WHERE TRIM(s.value) <> N'' AND LEFT(TRIM(s.value), 1) <> N'@'), N''),
         CASE WHEN EXISTS (SELECT 1 FROM STRING_SPLIT(ISNULL(r.area, N''), N',') s WHERE TRIM(s.value) <> N'' AND (LEFT(TRIM(s.value), 1) <> N'@' OR TRIM(s.value) = N'@__huerfano')) THEN 0 ELSE 1 END,
         ISNULL((SELECT TOP (1) LEFT(SUBSTRING(TRIM(s.value), 2, 400), 100) FROM STRING_SPLIT(ISNULL(r.area, N''), N',') s WHERE LEFT(TRIM(s.value), 1) = N'@'), N''),
         CASE WHEN EXISTS (SELECT 1 FROM apih.iniciativas i WHERE i.id = LEFT(j.ini, 100) COLLATE Latin1_General_BIN2) THEN 0 ELSE 1 END
  FROM @b x JOIN apih.registros r ON r.lista = N'APIH_Bitacora' AND r.id = x.id COLLATE DATABASE_DEFAULT
  CROSS APPLY (SELECT CASE WHEN ISJSON(STUFF(r.datos, 1, 3, N'')) = 1 AND SUBSTRING(r.datos, 4, 1) = N'{' THEN STUFF(r.datos, 1, 3, N'') END AS doc) d
  CROSS APPLY OPENJSON(ISNULL(d.doc, N'{}')) WITH (ini nvarchar(max), tipo nvarchar(max), tema nvarchar(max), autor nvarchar(max), ts nvarchar(max), texto nvarchar(max), meta nvarchar(max), inPres nvarchar(max)) j
  WHERE d.doc IS NOT NULL;
END
GO
CREATE OR ALTER TRIGGER apih.tr_iniciativas_bitacora ON apih.iniciativas AFTER INSERT, DELETE AS
BEGIN
  SET NOCOUNT ON;
  UPDATE b SET libre = CASE WHEN EXISTS (SELECT 1 FROM apih.iniciativas i WHERE i.id = b.ini) THEN 0 ELSE 1 END
  FROM apih.bitacora b JOIN (SELECT id FROM inserted UNION SELECT id FROM deleted) x ON x.id = b.ini;
END
GO
UPDATE apih.bitacora SET libre = 0 WHERE EXISTS (SELECT 1 FROM apih.iniciativas i WHERE i.id = bitacora.ini);
GO
CREATE INDEX ix_bitacora_ficha ON apih.bitacora (ficha, clave DESC) INCLUDE (ini, tipo, tema, alcance, comun, libre);
GO
CREATE VIEW apih.v_bitacora_resumen WITH SCHEMABINDING AS
SELECT alcance, comun, libre, tipo, tema, COUNT_BIG(*) AS n FROM apih.bitacora GROUP BY alcance, comun, libre, tipo, tema;
GO
CREATE UNIQUE CLUSTERED INDEX ix_v_bitacora_resumen ON apih.v_bitacora_resumen (alcance, comun, libre, tipo, tema);
