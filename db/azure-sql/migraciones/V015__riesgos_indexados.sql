-- Etapa 4 del plan para 1 millón: riesgos en tabla indexada, mantenida por disparador, con conteos para la matriz y los totales.
CREATE TABLE apih.riesgos (
  id          nvarchar(100) COLLATE Latin1_General_BIN2 NOT NULL CONSTRAINT pk_riesgos PRIMARY KEY,
  ini         nvarchar(100) COLLATE Latin1_General_BIN2 NOT NULL,
  descripcion nvarchar(max) NOT NULL,
  mit         nvarchar(max) NOT NULL,
  cat         nvarchar(100) COLLATE Latin1_General_BIN2 NOT NULL,
  estado      nvarchar(40)  COLLATE Latin1_General_BIN2 NOT NULL,
  dueno       nvarchar(200) COLLATE Latin1_General_BIN2 NOT NULL,
  prob        int NOT NULL,
  imp         int NOT NULL,
  alcance     nvarchar(200) COLLATE Latin1_General_BIN2 NOT NULL,
  comun       bit NOT NULL,
  ficha       nvarchar(100) COLLATE Latin1_General_BIN2 NOT NULL,
  -- copia de la iniciativa, para filtrar sin unir: sin iniciativa / en Stand By / propuesta
  libre       bit NOT NULL,
  sb          bit NOT NULL,
  es_prop     bit NOT NULL,
  cerrado     AS CAST(CASE WHEN estado = N'Cerrado' THEN 1 ELSE 0 END AS bit) PERSISTED NOT NULL,
  clave       AS CAST(CONCAT(200000 - prob * imp, N'|', id) AS nvarchar(120)) COLLATE Latin1_General_BIN2 PERSISTED NOT NULL   -- mayor exposición primero
);
CREATE INDEX ix_riesgos_clave ON apih.riesgos (clave) INCLUDE (ini, cat, estado, dueno, prob, imp, alcance, comun, libre, sb, es_prop, cerrado);
CREATE INDEX ix_riesgos_abiertos ON apih.riesgos (cerrado, clave) INCLUDE (ini, cat, estado, dueno, prob, imp, alcance, comun, libre, sb, es_prop);
CREATE INDEX ix_riesgos_ini ON apih.riesgos (ini, clave) INCLUDE (cat, estado, dueno, prob, imp, alcance, comun, libre, sb, es_prop, cerrado);
CREATE INDEX ix_riesgos_dueno ON apih.riesgos (dueno, clave) INCLUDE (ini, cat, estado, prob, imp, alcance, comun, libre, sb, es_prop, cerrado);
CREATE INDEX ix_riesgos_ficha ON apih.riesgos (ficha, clave) INCLUDE (ini, cat, estado, dueno, prob, imp, alcance, comun, libre, sb, es_prop, cerrado);
-- prefijo y número del id («RSK-12» → RSK, 12) para pedir el siguiente sin recorrer la lista
ALTER TABLE apih.riesgos ADD num AS TRY_CONVERT(bigint, CASE WHEN CHARINDEX(N'-', id) > 0 THEN SUBSTRING(id, CHARINDEX(N'-', id) + 1, 100) END) PERSISTED,
  pre AS CAST(LEFT(id, CASE WHEN CHARINDEX(N'-', id) > 0 THEN CHARINDEX(N'-', id) - 1 ELSE 0 END) AS nvarchar(100)) COLLATE Latin1_General_BIN2 PERSISTED;
GO
CREATE INDEX ix_riesgos_num ON apih.riesgos (pre, num DESC);
CREATE TABLE apih.riesgos_palabras (
  palabra nvarchar(60)  COLLATE Latin1_General_BIN2 NOT NULL,
  id      nvarchar(100) COLLATE Latin1_General_BIN2 NOT NULL,
  CONSTRAINT pk_riesgos_palabras PRIMARY KEY (palabra, id)
);
CREATE INDEX ix_riesgos_palabras_id ON apih.riesgos_palabras (id, palabra);
GO
CREATE OR ALTER TRIGGER apih.tr_registros_riesgos ON apih.registros AFTER INSERT, UPDATE, DELETE AS
BEGIN
  SET NOCOUNT ON;
  IF NOT EXISTS (SELECT 1 FROM inserted WHERE lista = N'APIH_Riesgos') AND NOT EXISTS (SELECT 1 FROM deleted WHERE lista = N'APIH_Riesgos') RETURN;
  DECLARE @r TABLE (id nvarchar(100) COLLATE Latin1_General_BIN2 PRIMARY KEY);
  INSERT INTO @r SELECT id COLLATE Latin1_General_BIN2 FROM inserted WHERE lista = N'APIH_Riesgos' UNION SELECT id COLLATE Latin1_General_BIN2 FROM deleted WHERE lista = N'APIH_Riesgos';
  DELETE t FROM apih.riesgos t JOIN @r x ON x.id = t.id;
  INSERT INTO apih.riesgos (id, ini, descripcion, mit, cat, estado, dueno, prob, imp, alcance, comun, ficha, libre, sb, es_prop)
  SELECT x.id, ISNULL(LEFT(j.ini, 100), N''), ISNULL(j.[desc], N''), ISNULL(j.mit, N''), ISNULL(LEFT(j.cat, 100), N''), ISNULL(LEFT(j.estado, 40), N''), ISNULL(LEFT(j.dueno, 200), N''),
         ISNULL(TRY_CONVERT(int, j.prob), 0), ISNULL(TRY_CONVERT(int, j.imp), 0),
         ISNULL((SELECT LEFT(STRING_AGG(CAST(TRIM(s.value) AS nvarchar(max)), N',') WITHIN GROUP (ORDER BY TRIM(s.value)), 200) FROM STRING_SPLIT(ISNULL(r.area, N''), N',') s WHERE TRIM(s.value) <> N'' AND LEFT(TRIM(s.value), 1) <> N'@'), N''),
         CASE WHEN EXISTS (SELECT 1 FROM STRING_SPLIT(ISNULL(r.area, N''), N',') s WHERE TRIM(s.value) <> N'' AND (LEFT(TRIM(s.value), 1) <> N'@' OR TRIM(s.value) = N'@__huerfano')) THEN 0 ELSE 1 END,
         ISNULL((SELECT TOP (1) LEFT(SUBSTRING(TRIM(s.value), 2, 400), 100) FROM STRING_SPLIT(ISNULL(r.area, N''), N',') s WHERE LEFT(TRIM(s.value), 1) = N'@'), N''),
         CASE WHEN i.id IS NULL THEN 1 ELSE 0 END, CASE WHEN i.estado = N'Stand By' THEN 1 ELSE 0 END, ISNULL(i.es_prop, 0)
  FROM @r x JOIN apih.registros r ON r.lista = N'APIH_Riesgos' AND r.id = x.id COLLATE DATABASE_DEFAULT
  CROSS APPLY (SELECT CASE WHEN ISJSON(STUFF(r.datos, 1, 3, N'')) = 1 AND SUBSTRING(r.datos, 4, 1) = N'{' THEN STUFF(r.datos, 1, 3, N'') END AS doc) d
  CROSS APPLY OPENJSON(ISNULL(d.doc, N'{}')) WITH (ini nvarchar(max), [desc] nvarchar(max), mit nvarchar(max), cat nvarchar(max), estado nvarchar(max), dueno nvarchar(max), prob nvarchar(max), imp nvarchar(max)) j
  LEFT JOIN apih.iniciativas i ON i.id = LEFT(j.ini, 100) COLLATE Latin1_General_BIN2
  WHERE d.doc IS NOT NULL;
END
GO
CREATE OR ALTER TRIGGER apih.tr_iniciativas_riesgos ON apih.iniciativas AFTER INSERT, UPDATE, DELETE AS
BEGIN
  SET NOCOUNT ON;
  UPDATE r SET libre = CASE WHEN i.id IS NULL THEN 1 ELSE 0 END, sb = CASE WHEN i.estado = N'Stand By' THEN 1 ELSE 0 END, es_prop = ISNULL(i.es_prop, 0)
  FROM apih.riesgos r
  JOIN (SELECT id FROM inserted UNION SELECT id FROM deleted) x ON x.id = r.ini
  LEFT JOIN apih.iniciativas i ON i.id = r.ini
  WHERE r.libre <> CASE WHEN i.id IS NULL THEN 1 ELSE 0 END OR r.sb <> CASE WHEN i.estado = N'Stand By' THEN 1 ELSE 0 END OR r.es_prop <> ISNULL(i.es_prop, 0);
END
GO
CREATE OR ALTER TRIGGER apih.tr_riesgos_palabras ON apih.riesgos AFTER INSERT, UPDATE, DELETE AS
BEGIN
  SET NOCOUNT ON;
  IF EXISTS (SELECT 1 FROM inserted) AND EXISTS (SELECT 1 FROM deleted) AND NOT (UPDATE(descripcion) OR UPDATE(dueno)) RETURN;
  DELETE p FROM apih.riesgos_palabras p JOIN deleted d ON d.id = p.id;
  INSERT INTO apih.riesgos_palabras (palabra, id)
  SELECT w.palabra, i.id FROM inserted i CROSS APPLY apih.palabras(CONCAT(i.descripcion, N' ', i.id COLLATE DATABASE_DEFAULT, N' ', i.dueno COLLATE DATABASE_DEFAULT)) w;
END
GO
UPDATE apih.registros SET datos = datos WHERE lista = N'APIH_Riesgos';
GO
CREATE VIEW apih.v_riesgos_resumen WITH SCHEMABINDING AS
SELECT alcance, comun, libre, sb, es_prop, estado, cat, prob, imp, COUNT_BIG(*) AS n FROM apih.riesgos GROUP BY alcance, comun, libre, sb, es_prop, estado, cat, prob, imp;
GO
CREATE UNIQUE CLUSTERED INDEX ix_v_riesgos_resumen ON apih.v_riesgos_resumen (alcance, comun, libre, sb, es_prop, estado, cat, prob, imp);
GO
-- exposición abierta por iniciativa y dueños existentes
CREATE VIEW apih.v_riesgos_ini WITH SCHEMABINDING AS
SELECT ini, alcance, comun, libre, sb, es_prop, SUM(prob * imp) AS v, COUNT_BIG(*) AS n FROM apih.riesgos WHERE cerrado = 0 GROUP BY ini, alcance, comun, libre, sb, es_prop;
GO
CREATE UNIQUE CLUSTERED INDEX ix_v_riesgos_ini ON apih.v_riesgos_ini (ini, alcance, comun, libre, sb, es_prop);
GO
CREATE VIEW apih.v_riesgos_duenos WITH SCHEMABINDING AS
SELECT dueno, alcance, comun, COUNT_BIG(*) AS n FROM apih.riesgos GROUP BY dueno, alcance, comun;
GO
CREATE UNIQUE CLUSTERED INDEX ix_v_riesgos_duenos ON apih.v_riesgos_duenos (dueno, alcance, comun);
