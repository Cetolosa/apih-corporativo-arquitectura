-- Etapa 4 del plan para 1 millón: bitácora en tabla indexada, mantenida por disparador, y conteos por alcance, tipo y tema.
CREATE TABLE apih.bitacora (
  id        nvarchar(100) COLLATE Latin1_General_BIN2 NOT NULL CONSTRAINT pk_bitacora PRIMARY KEY,
  ini       nvarchar(100) COLLATE Latin1_General_BIN2 NOT NULL,
  tipo      nvarchar(40)  COLLATE Latin1_General_BIN2 NOT NULL,
  tema      nvarchar(120) COLLATE Latin1_General_BIN2 NOT NULL,
  autor     nvarchar(200) NOT NULL,
  ts        nvarchar(40)  COLLATE Latin1_General_BIN2 NOT NULL,
  texto     nvarchar(max) NOT NULL,
  texto_pub nvarchar(max) NULL,      -- texto sin montos, para quien no los ve; NULL = no se busca en él
  meta      nvarchar(max) NULL,
  en_pres   bit NOT NULL,
  alcance   nvarchar(200) COLLATE Latin1_General_BIN2 NOT NULL,   -- áreas de la fila, sin fichas
  comun     bit NOT NULL,            -- sin área: la ven todos
  ficha     nvarchar(100) COLLATE Latin1_General_BIN2 NOT NULL,   -- «id» de la ficha @id, para perfiles restringidos a proyectos
  clave AS CAST(CONCAT(ts, N'|', id) AS nvarchar(150)) COLLATE Latin1_General_BIN2 PERSISTED NOT NULL   -- orden y cursor
);
CREATE INDEX ix_bitacora_clave ON apih.bitacora (clave DESC) INCLUDE (ini, tipo, tema, alcance, comun, ficha);
CREATE INDEX ix_bitacora_ini ON apih.bitacora (ini, clave DESC) INCLUDE (tipo, tema, alcance, comun, ficha);
CREATE INDEX ix_bitacora_tema ON apih.bitacora (tema, clave DESC) INCLUDE (ini, tipo, alcance, comun, ficha);
GO
CREATE OR ALTER TRIGGER apih.tr_registros_bitacora ON apih.registros AFTER INSERT, UPDATE, DELETE AS
BEGIN
  SET NOCOUNT ON;
  IF NOT EXISTS (SELECT 1 FROM inserted WHERE lista = N'APIH_Bitacora') AND NOT EXISTS (SELECT 1 FROM deleted WHERE lista = N'APIH_Bitacora') RETURN;
  DECLARE @b TABLE (id nvarchar(100) COLLATE Latin1_General_BIN2 PRIMARY KEY);
  INSERT INTO @b SELECT id COLLATE Latin1_General_BIN2 FROM inserted WHERE lista = N'APIH_Bitacora' UNION SELECT id COLLATE Latin1_General_BIN2 FROM deleted WHERE lista = N'APIH_Bitacora';
  DELETE t FROM apih.bitacora t JOIN @b x ON x.id = t.id;
  INSERT INTO apih.bitacora (id, ini, tipo, tema, autor, ts, texto, texto_pub, meta, en_pres, alcance, comun, ficha)
  SELECT x.id, ISNULL(LEFT(j.ini, 100), N''), ISNULL(LEFT(j.tipo, 40), N''), ISNULL(LEFT(j.tema, 120), N''), ISNULL(LEFT(j.autor, 200), N''), ISNULL(LEFT(j.ts, 40), N''), ISNULL(j.texto, N''),
         -- sin marcas de monto el texto se puede buscar tal cual; con ellas lo completa la aplicación al guardar
         CASE WHEN j.texto LIKE N'%resupuesto%' OR j.texto LIKE N'%Costo estimado%' THEN NULL ELSE ISNULL(j.texto, N'') END,
         j.meta, CASE WHEN j.inPres = N'false' THEN 0 ELSE 1 END,
         ISNULL((SELECT LEFT(STRING_AGG(CAST(TRIM(s.value) AS nvarchar(max)), N',') WITHIN GROUP (ORDER BY TRIM(s.value)), 200) FROM STRING_SPLIT(ISNULL(r.area, N''), N',') s WHERE TRIM(s.value) <> N'' AND LEFT(TRIM(s.value), 1) <> N'@'), N''),
         CASE WHEN EXISTS (SELECT 1 FROM STRING_SPLIT(ISNULL(r.area, N''), N',') s WHERE TRIM(s.value) <> N'' AND (LEFT(TRIM(s.value), 1) <> N'@' OR TRIM(s.value) = N'@__huerfano')) THEN 0 ELSE 1 END,
         ISNULL((SELECT TOP (1) LEFT(SUBSTRING(TRIM(s.value), 2, 400), 100) FROM STRING_SPLIT(ISNULL(r.area, N''), N',') s WHERE LEFT(TRIM(s.value), 1) = N'@'), N'')
  FROM @b x JOIN apih.registros r ON r.lista = N'APIH_Bitacora' AND r.id = x.id COLLATE DATABASE_DEFAULT
  CROSS APPLY (SELECT CASE WHEN ISJSON(STUFF(r.datos, 1, 3, N'')) = 1 AND SUBSTRING(r.datos, 4, 1) = N'{' THEN STUFF(r.datos, 1, 3, N'') END AS doc) d
  CROSS APPLY OPENJSON(ISNULL(d.doc, N'{}')) WITH (ini nvarchar(max), tipo nvarchar(max), tema nvarchar(max), autor nvarchar(max), ts nvarchar(max), texto nvarchar(max), meta nvarchar(max), inPres nvarchar(max)) j
  WHERE d.doc IS NOT NULL;
END
GO
UPDATE apih.registros SET datos = datos WHERE lista = N'APIH_Bitacora';
GO
CREATE VIEW apih.v_bitacora_resumen WITH SCHEMABINDING AS
SELECT alcance, comun, tipo, tema, COUNT_BIG(*) AS n FROM apih.bitacora GROUP BY alcance, comun, tipo, tema;
GO
CREATE UNIQUE CLUSTERED INDEX ix_v_bitacora_resumen ON apih.v_bitacora_resumen (alcance, comun, tipo, tema);
