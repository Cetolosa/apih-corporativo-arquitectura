-- Etapa 3 del plan para 1 millón: conteos de hitos por alcance y fecha, mantenidos por SQL Server (vista indexada), para no recorrer los hitos al pedir totales.
ALTER TABLE apih.iniciativas ADD alcance nvarchar(200) COLLATE Latin1_General_BIN2 NOT NULL CONSTRAINT df_iniciativas_alcance DEFAULT N'';
GO
CREATE OR ALTER TRIGGER apih.tr_registros_indices ON apih.registros AFTER INSERT, UPDATE, DELETE AS
BEGIN
  SET NOCOUNT ON;
  DECLARE @h TABLE (id nvarchar(100) COLLATE Latin1_General_BIN2 PRIMARY KEY);
  DECLARE @i TABLE (id nvarchar(100) COLLATE Latin1_General_BIN2 PRIMARY KEY);
  INSERT INTO @h SELECT id COLLATE Latin1_General_BIN2 FROM inserted WHERE lista = N'APIH_Hitos' UNION SELECT id COLLATE Latin1_General_BIN2 FROM deleted WHERE lista = N'APIH_Hitos';
  INSERT INTO @i SELECT id COLLATE Latin1_General_BIN2 FROM inserted WHERE lista IN (N'APIH_Proyectos', N'APIH_Propuestas') UNION SELECT id COLLATE Latin1_General_BIN2 FROM deleted WHERE lista IN (N'APIH_Proyectos', N'APIH_Propuestas');

  IF EXISTS (SELECT 1 FROM @h)
  BEGIN
    DELETE t FROM apih.hitos t JOIN @h x ON x.id = t.id;
    INSERT INTO apih.hitos (id, ini, nombre, cat, fase, resp, fecha, fecha_real, completado)
    SELECT x.id, ISNULL(LEFT(j.ini, 100), N''), ISNULL(LEFT(j.nombre, 400), N''), ISNULL(LEFT(j.cat, 100), N''), ISNULL(LEFT(j.fase, 100), N''), ISNULL(LEFT(j.resp, 200), N''),
           ISNULL(LEFT(j.fecha, 40), N''), ISNULL(LEFT(j.fechaReal, 40), N''), CASE WHEN j.completado = N'true' THEN 1 ELSE 0 END
    FROM @h x JOIN apih.registros r ON r.lista = N'APIH_Hitos' AND r.id = x.id COLLATE DATABASE_DEFAULT
    CROSS APPLY (SELECT CASE WHEN ISJSON(STUFF(r.datos, 1, 3, N'')) = 1 AND SUBSTRING(r.datos, 4, 1) = N'{' THEN STUFF(r.datos, 1, 3, N'') END AS doc) d
    CROSS APPLY OPENJSON(ISNULL(d.doc, N'{}')) WITH (ini nvarchar(max), nombre nvarchar(max), cat nvarchar(max), fase nvarchar(max), resp nvarchar(max), fecha nvarchar(max), fechaReal nvarchar(max), completado nvarchar(max)) j
    WHERE d.doc IS NOT NULL;
  END

  IF EXISTS (SELECT 1 FROM @i)
  BEGIN
    DECLARE @v TABLE (id nvarchar(100) COLLATE Latin1_General_BIN2 PRIMARY KEY, lista nvarchar(40), area nvarchar(400), doc nvarchar(max));
    INSERT INTO @v SELECT id, lista, area, doc FROM (
      SELECT x.id, r.lista, ISNULL(r.area, N'') AS area, STUFF(r.datos, 1, 3, N'') AS doc, ROW_NUMBER() OVER (PARTITION BY x.id ORDER BY r.lista) AS n
      FROM @i x JOIN apih.registros r ON r.id = x.id COLLATE DATABASE_DEFAULT AND r.lista IN (N'APIH_Proyectos', N'APIH_Propuestas')
      WHERE SUBSTRING(r.datos, 4, 1) = N'{' AND ISJSON(STUFF(r.datos, 1, 3, N'')) = 1) q WHERE n = 1;
    DELETE t FROM apih.iniciativa_areas t JOIN @i x ON x.id = t.ini;
    INSERT INTO apih.iniciativa_areas (ini, area)
    SELECT DISTINCT v.id, LEFT(TRIM(s.value), 200) FROM @v v CROSS APPLY STRING_SPLIT(v.area, N',') s WHERE TRIM(s.value) <> N'' AND LEFT(TRIM(s.value), 1) <> N'@';

    -- solo se toca la fila si cambió algo que se consulta: así guardar un hito no mueve los conteos de toda la iniciativa
    DECLARE @n TABLE (id nvarchar(100) COLLATE Latin1_General_BIN2 PRIMARY KEY, titulo nvarchar(400), lider nvarchar(200) COLLATE Latin1_General_BIN2, estado nvarchar(40) COLLATE Latin1_General_BIN2, es_prop bit, comun bit, con_ficha bit, alcance nvarchar(200) COLLATE Latin1_General_BIN2);
    INSERT INTO @n
    SELECT v.id, LEFT(j.titulo, 400), LEFT(j.lider, 200), ISNULL(LEFT(j.estado, 40), N''),
           CASE WHEN v.lista = N'APIH_Propuestas' OR j.tipo = N'Propuesta' THEN 1 ELSE 0 END,
           CASE WHEN EXISTS (SELECT 1 FROM apih.iniciativa_areas a WHERE a.ini = v.id) THEN 0 ELSE 1 END,
           CASE WHEN CHARINDEX(N'@', v.area) > 0 THEN 1 ELSE 0 END,
           ISNULL((SELECT LEFT(STRING_AGG(CAST(a.area AS nvarchar(max)), N',') WITHIN GROUP (ORDER BY a.area), 200) FROM apih.iniciativa_areas a WHERE a.ini = v.id), N'')
    FROM @v v CROSS APPLY OPENJSON(v.doc) WITH (titulo nvarchar(max), lider nvarchar(max), estado nvarchar(max), tipo nvarchar(max)) j;

    DELETE t FROM apih.iniciativas t JOIN @i x ON x.id = t.id WHERE NOT EXISTS (SELECT 1 FROM @n n WHERE n.id = t.id);
    UPDATE t SET titulo = n.titulo, lider = n.lider, estado = n.estado, es_prop = n.es_prop, comun = n.comun, con_ficha = n.con_ficha, alcance = n.alcance
    FROM apih.iniciativas t JOIN @n n ON n.id = t.id
    WHERE EXISTS (SELECT n.titulo COLLATE Latin1_General_BIN2, n.lider, n.estado, n.es_prop, n.comun, n.con_ficha, n.alcance EXCEPT SELECT t.titulo COLLATE Latin1_General_BIN2, t.lider, t.estado, t.es_prop, t.comun, t.con_ficha, t.alcance);
    INSERT INTO apih.iniciativas (id, titulo, lider, estado, es_prop, comun, con_ficha, alcance)
    SELECT n.id, n.titulo, n.lider, n.estado, n.es_prop, n.comun, n.con_ficha, n.alcance FROM @n n WHERE NOT EXISTS (SELECT 1 FROM apih.iniciativas t WHERE t.id = n.id);
  END
END
GO
-- completa la columna nueva con lo existente
UPDATE apih.registros SET datos = datos WHERE lista IN (N'APIH_Proyectos', N'APIH_Propuestas');
GO
-- prefijo y número del id («HIT-12» → HIT, 12) para pedir el siguiente sin recorrer la lista
ALTER TABLE apih.hitos ADD num AS TRY_CONVERT(bigint, CASE WHEN CHARINDEX(N'-', id) > 0 THEN SUBSTRING(id, CHARINDEX(N'-', id) + 1, 100) END) PERSISTED,
  pre AS CAST(LEFT(id, CASE WHEN CHARINDEX(N'-', id) > 0 THEN CHARINDEX(N'-', id) - 1 ELSE 0 END) AS nvarchar(100)) COLLATE Latin1_General_BIN2 PERSISTED;
GO
CREATE INDEX ix_hitos_num ON apih.hitos (pre, num DESC);
CREATE INDEX ix_hitos_resp ON apih.hitos (resp, clave) INCLUDE (ini, cat, fecha, completado);
CREATE INDEX ix_iniciativas_lider ON apih.iniciativas (lider);
GO
CREATE VIEW apih.v_hitos_resumen WITH SCHEMABINDING AS
SELECT i.alcance, i.es_prop, h.completado, h.fecha, h.cat, COUNT_BIG(*) AS n
FROM apih.hitos h JOIN apih.iniciativas i ON i.id = h.ini
WHERE i.estado <> N'Stand By' AND i.estado <> N'Cancelado'
GROUP BY i.alcance, i.es_prop, h.completado, h.fecha, h.cat;
GO
CREATE UNIQUE CLUSTERED INDEX ix_v_hitos_resumen ON apih.v_hitos_resumen (alcance, es_prop, completado, fecha, cat);
