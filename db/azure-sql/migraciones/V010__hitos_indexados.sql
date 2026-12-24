-- Etapa 2 del plan para 1 millón: copia tipada e indexada de hitos e iniciativas, para leer una página sin recorrer apih.registros.
-- apih.registros sigue siendo la fuente; el disparador mantiene la copia en la misma transacción. Revertir: quitar el disparador y las tres tablas.
CREATE TABLE apih.iniciativas (
  id       nvarchar(100) COLLATE Latin1_General_BIN2 NOT NULL CONSTRAINT pk_iniciativas PRIMARY KEY,
  titulo   nvarchar(400) NULL,
  lider    nvarchar(200) COLLATE Latin1_General_BIN2 NULL,
  estado   nvarchar(40)  COLLATE Latin1_General_BIN2 NOT NULL,
  es_prop  bit NOT NULL,
  comun    bit NOT NULL,   -- sin área propia: visible para todas las áreas
  con_ficha bit NOT NULL   -- el alcance nombra a la iniciativa (@id): límite para perfiles restringidos a proyectos
);
CREATE TABLE apih.iniciativa_areas (
  ini  nvarchar(100) COLLATE Latin1_General_BIN2 NOT NULL,
  area nvarchar(200) COLLATE Latin1_General_BIN2 NOT NULL,
  CONSTRAINT pk_iniciativa_areas PRIMARY KEY (ini, area)
);
CREATE TABLE apih.hitos (
  id         nvarchar(100) COLLATE Latin1_General_BIN2 NOT NULL CONSTRAINT pk_hitos PRIMARY KEY,
  ini        nvarchar(100) COLLATE Latin1_General_BIN2 NOT NULL,
  nombre     nvarchar(400) NOT NULL,
  cat        nvarchar(100) NOT NULL,
  fase       nvarchar(100) NOT NULL,
  resp       nvarchar(200) COLLATE Latin1_General_BIN2 NOT NULL,
  fecha      nvarchar(40)  COLLATE Latin1_General_BIN2 NOT NULL,
  fecha_real nvarchar(40)  COLLATE Latin1_General_BIN2 NOT NULL,
  completado bit NOT NULL,
  clave AS CAST(CONCAT(CASE WHEN completado = 1 THEN N'9|' ELSE N'0|' END, fecha, N'|', id) AS nvarchar(150)) COLLATE Latin1_General_BIN2 PERSISTED NOT NULL   -- orden y cursor
);
CREATE INDEX ix_hitos_clave ON apih.hitos (clave) INCLUDE (ini, resp, cat, fecha, fecha_real, completado, nombre);
CREATE INDEX ix_hitos_ini ON apih.hitos (ini, clave) INCLUDE (resp, cat, fecha, fecha_real, completado, nombre);
CREATE INDEX ix_hitos_pendientes ON apih.hitos (completado, fecha) INCLUDE (ini, resp);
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
    DELETE t FROM apih.iniciativas t JOIN @i x ON x.id = t.id;
    DELETE t FROM apih.iniciativa_areas t JOIN @i x ON x.id = t.ini;
    DECLARE @v TABLE (id nvarchar(100) COLLATE Latin1_General_BIN2 PRIMARY KEY, lista nvarchar(40), area nvarchar(400), doc nvarchar(max));
    INSERT INTO @v SELECT id, lista, area, doc FROM (
      SELECT x.id, r.lista, ISNULL(r.area, N'') AS area, STUFF(r.datos, 1, 3, N'') AS doc, ROW_NUMBER() OVER (PARTITION BY x.id ORDER BY r.lista) AS n
      FROM @i x JOIN apih.registros r ON r.id = x.id COLLATE DATABASE_DEFAULT AND r.lista IN (N'APIH_Proyectos', N'APIH_Propuestas')
      WHERE SUBSTRING(r.datos, 4, 1) = N'{' AND ISJSON(STUFF(r.datos, 1, 3, N'')) = 1) q WHERE n = 1;
    INSERT INTO apih.iniciativa_areas (ini, area)
    SELECT DISTINCT v.id, LEFT(TRIM(s.value), 200) FROM @v v CROSS APPLY STRING_SPLIT(v.area, N',') s WHERE TRIM(s.value) <> N'' AND LEFT(TRIM(s.value), 1) <> N'@';
    INSERT INTO apih.iniciativas (id, titulo, lider, estado, es_prop, comun, con_ficha)
    SELECT v.id, LEFT(j.titulo, 400), LEFT(j.lider, 200), ISNULL(LEFT(j.estado, 40), N''),
           CASE WHEN v.lista = N'APIH_Propuestas' OR j.tipo = N'Propuesta' THEN 1 ELSE 0 END,
           CASE WHEN EXISTS (SELECT 1 FROM apih.iniciativa_areas a WHERE a.ini = v.id) THEN 0 ELSE 1 END,
           CASE WHEN CHARINDEX(N'@', v.area) > 0 THEN 1 ELSE 0 END
    FROM @v v CROSS APPLY OPENJSON(v.doc) WITH (titulo nvarchar(max), lider nvarchar(max), estado nvarchar(max), tipo nvarchar(max)) j;
  END
END
GO
-- Carga de lo existente: una actualización sin cambios dispara el mantenimiento de todas las filas afectadas.
UPDATE apih.registros SET datos = datos WHERE lista IN (N'APIH_Hitos', N'APIH_Proyectos', N'APIH_Propuestas');
