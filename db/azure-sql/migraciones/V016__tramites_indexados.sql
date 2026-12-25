-- Etapa 4 del plan para 1 millón: decisiones, cambios y compromisos (incluidos los de actas de comité) en una tabla indexada, mantenida por disparador.
CREATE TABLE apih.tramites (
  num      bigint IDENTITY(1,1) NOT NULL CONSTRAINT uq_tramites_num UNIQUE,
  origen   nvarchar(40)  COLLATE Latin1_General_BIN2 NOT NULL,   -- lista del registro
  reg      nvarchar(100) COLLATE Latin1_General_BIN2 NOT NULL,   -- id del registro
  k        nvarchar(20)  COLLATE Latin1_General_BIN2 NOT NULL,   -- «acciones» o «compromisos» si está dentro de un comité
  pos      int NOT NULL,
  clase    nvarchar(3)   COLLATE Latin1_General_BIN2 NOT NULL,   -- dec, cam, acu
  id       nvarchar(100) COLLATE Latin1_General_BIN2 NOT NULL,
  ini      nvarchar(100) COLLATE Latin1_General_BIN2 NOT NULL,
  tipo     nvarchar(100) COLLATE Latin1_General_BIN2 NOT NULL,
  estado   nvarchar(40)  COLLATE Latin1_General_BIN2 NOT NULL,
  abierto  bit NOT NULL,
  persona  nvarchar(200) COLLATE Latin1_General_BIN2 NOT NULL,   -- solicita (decisión y cambio) o responsable (compromiso)
  de       nvarchar(200) COLLATE Latin1_General_BIN2 NOT NULL,
  fecha    nvarchar(40)  COLLATE Latin1_General_BIN2 NOT NULL,   -- límite, o fecha de creación en los cambios
  busca    nvarchar(max) NOT NULL,
  alcance  nvarchar(200) COLLATE Latin1_General_BIN2 NOT NULL,
  comun    bit NOT NULL,
  ficha    nvarchar(100) COLLATE Latin1_General_BIN2 NOT NULL,
  libre    bit NOT NULL,
  areas    nvarchar(200) COLLATE Latin1_General_BIN2 NOT NULL,   -- áreas de la iniciativa del punto (filtro por área)
  sb       bit NOT NULL,
  -- abiertos primero, por fecha
  clave    AS CAST(CONCAT(CASE WHEN abierto = 1 THEN N'0|' ELSE N'1|' END, CASE WHEN fecha = N'' AND clase <> N'cam' THEN N'9' ELSE fecha END, N'|', id, N'|', reg, N'|', k, N'|', pos) AS nvarchar(300)) COLLATE Latin1_General_BIN2 PERSISTED NOT NULL,
  fkpi     AS CAST(CASE WHEN clase = N'acu' THEN fecha ELSE N'' END AS nvarchar(40)) COLLATE Latin1_General_BIN2 PERSISTED NOT NULL,   -- la fecha solo importa en los totales de compromisos
  pre      AS CAST(LEFT(id, CASE WHEN CHARINDEX(N'-', id) > 0 THEN CHARINDEX(N'-', id) - 1 ELSE 0 END) AS nvarchar(100)) COLLATE Latin1_General_BIN2 PERSISTED,
  consec   AS TRY_CONVERT(bigint, CASE WHEN CHARINDEX(N'-', id) > 0 THEN SUBSTRING(id, CHARINDEX(N'-', id) + 1, 100) END) PERSISTED,
  CONSTRAINT pk_tramites PRIMARY KEY (origen, reg, k, pos)
);
CREATE INDEX ix_tramites_clave ON apih.tramites (clase, clave) INCLUDE (ini, tipo, estado, abierto, persona, de, fecha, alcance, comun, libre, areas, sb, ficha);
CREATE INDEX ix_tramites_estado ON apih.tramites (clase, estado, clave) INCLUDE (ini, tipo, abierto, persona, de, alcance, comun, libre, areas, sb, ficha);
CREATE INDEX ix_tramites_tipo ON apih.tramites (clase, tipo, clave) INCLUDE (ini, estado, abierto, persona, alcance, comun, libre, areas, sb, ficha);
CREATE INDEX ix_tramites_ini ON apih.tramites (ini, clase, clave) INCLUDE (tipo, estado, abierto, persona, de, alcance, comun, libre, areas, sb);
CREATE INDEX ix_tramites_persona ON apih.tramites (clase, persona, clave) INCLUDE (ini, tipo, estado, abierto, de, fecha, alcance, comun, libre, areas, sb);
CREATE INDEX ix_tramites_de ON apih.tramites (clase, de, clave) INCLUDE (ini, estado, abierto, persona, fecha, alcance, comun, libre, areas, sb);
CREATE INDEX ix_tramites_ficha ON apih.tramites (clase, ficha, clave) INCLUDE (ini, tipo, estado, abierto, persona, de, fecha, alcance, comun, libre, areas, sb);
CREATE INDEX ix_tramites_num ON apih.tramites (origen, pre, consec DESC);
CREATE TABLE apih.tramites_palabras (
  palabra nvarchar(60) COLLATE Latin1_General_BIN2 NOT NULL,
  num     bigint NOT NULL,
  CONSTRAINT pk_tramites_palabras PRIMARY KEY (palabra, num)
);
CREATE INDEX ix_tramites_palabras_num ON apih.tramites_palabras (num, palabra);
GO
CREATE OR ALTER TRIGGER apih.tr_registros_tramites ON apih.registros AFTER INSERT, UPDATE, DELETE AS
BEGIN
  SET NOCOUNT ON;
  DECLARE @r TABLE (origen nvarchar(40) COLLATE Latin1_General_BIN2, reg nvarchar(100) COLLATE Latin1_General_BIN2, PRIMARY KEY (origen, reg));
  INSERT INTO @r SELECT lista COLLATE Latin1_General_BIN2, id COLLATE Latin1_General_BIN2 FROM inserted WHERE lista IN (N'APIH_Decisiones', N'APIH_Cambios', N'APIH_Compromisos', N'APIH_Comites')
    UNION SELECT lista COLLATE Latin1_General_BIN2, id COLLATE Latin1_General_BIN2 FROM deleted WHERE lista IN (N'APIH_Decisiones', N'APIH_Cambios', N'APIH_Compromisos', N'APIH_Comites');
  IF NOT EXISTS (SELECT 1 FROM @r) RETURN;
  DELETE t FROM apih.tramites t JOIN @r x ON x.origen = t.origen AND x.reg = t.reg;
  WITH doc AS (
    SELECT x.origen, x.reg, ISNULL(r.area, N'') AS area, d.doc
    FROM @r x JOIN apih.registros r ON r.lista = x.origen COLLATE DATABASE_DEFAULT AND r.id = x.reg COLLATE DATABASE_DEFAULT
    CROSS APPLY (SELECT CASE WHEN ISJSON(STUFF(r.datos, 1, 3, N'')) = 1 AND SUBSTRING(r.datos, 4, 1) = N'{' THEN STUFF(r.datos, 1, 3, N'') END AS doc) d
    WHERE d.doc IS NOT NULL
  ), item AS (
    SELECT origen, reg, area, N'' AS k, 0 AS pos, doc FROM doc WHERE origen <> N'APIH_Comites'
    UNION ALL
    SELECT d.origen, d.reg, d.area, a.k, CONVERT(int, e.[key]), e.value
    FROM doc d CROSS APPLY (VALUES (N'acciones'), (N'compromisos')) a(k)
    CROSS APPLY OPENJSON(d.doc, CONCAT(N'$.', a.k)) e
    WHERE d.origen = N'APIH_Comites' AND e.type = 5
  ), campos AS (
    SELECT i.origen, i.reg, i.k, i.pos, i.area,
           CASE i.origen WHEN N'APIH_Decisiones' THEN N'dec' WHEN N'APIH_Cambios' THEN N'cam' ELSE N'acu' END AS clase,
           CASE WHEN i.origen = N'APIH_Comites' THEN ISNULL(j.id, N'') ELSE i.reg END AS id,
           ISNULL(j.ini, N'') AS ini, ISNULL(j.tipo, N'') AS tipo,
           CASE WHEN i.origen = N'APIH_Comites' THEN CASE WHEN j.estado IN (N'Abierta', N'Abierto') THEN N'Abierto' ELSE N'Cumplido' END ELSE ISNULL(j.estado, N'') END AS estado,
           ISNULL(CASE WHEN i.origen IN (N'APIH_Decisiones', N'APIH_Cambios') THEN j.solicita ELSE j.resp END, N'') AS persona,
           CASE WHEN i.origen = N'APIH_Compromisos' THEN ISNULL(j.de, N'') ELSE N'' END AS de,
           ISNULL(CASE WHEN i.origen = N'APIH_Cambios' THEN j.creada ELSE j.limite END, N'') AS fecha,
           CASE i.origen WHEN N'APIH_Decisiones' THEN CONCAT(j.titulo, N' ', j.recomendacion)
                         WHEN N'APIH_Cambios' THEN CONCAT(j.[desc], N' ', j.motivo, N' ', j.solicita)
                         WHEN N'APIH_Compromisos' THEN CONCAT(j.texto, N' ', j.resp, N' ', j.de, N' ', j.tema)
                         ELSE CONCAT(j.texto, N' ', j.resp) END AS busca
    FROM item i CROSS APPLY OPENJSON(i.doc) WITH (id nvarchar(max), ini nvarchar(max), tipo nvarchar(max), estado nvarchar(max), solicita nvarchar(max), resp nvarchar(max), de nvarchar(max), limite nvarchar(max), creada nvarchar(max),
      titulo nvarchar(max), recomendacion nvarchar(max), [desc] nvarchar(max), motivo nvarchar(max), texto nvarchar(max), tema nvarchar(max)) j
  )
  INSERT INTO apih.tramites (origen, reg, k, pos, clase, id, ini, tipo, estado, abierto, persona, de, fecha, busca, alcance, comun, ficha, libre, areas, sb)
  SELECT c.origen, c.reg, c.k, c.pos, c.clase, LEFT(c.id, 100), LEFT(c.ini, 100), LEFT(c.tipo, 100), LEFT(c.estado, 40),
         CASE WHEN (c.clase = N'dec' AND c.estado = N'Pendiente') OR (c.clase = N'cam' AND c.estado = N'Solicitado') OR (c.clase = N'acu' AND c.estado = N'Abierto') THEN 1 ELSE 0 END,
         LEFT(c.persona, 200), LEFT(c.de, 200), LEFT(c.fecha, 40), c.busca,
         ISNULL((SELECT LEFT(STRING_AGG(CAST(TRIM(s.value) AS nvarchar(max)), N',') WITHIN GROUP (ORDER BY TRIM(s.value)), 200) FROM STRING_SPLIT(c.area, N',') s WHERE TRIM(s.value) <> N'' AND LEFT(TRIM(s.value), 1) <> N'@'), N''),
         CASE WHEN EXISTS (SELECT 1 FROM STRING_SPLIT(c.area, N',') s WHERE TRIM(s.value) <> N'' AND (LEFT(TRIM(s.value), 1) <> N'@' OR TRIM(s.value) = N'@__huerfano')) THEN 0 ELSE 1 END,
         ISNULL((SELECT TOP (1) LEFT(SUBSTRING(TRIM(s.value), 2, 400), 100) FROM STRING_SPLIT(c.area, N',') s WHERE LEFT(TRIM(s.value), 1) = N'@'), N''),
         CASE WHEN n.id IS NULL THEN 1 ELSE 0 END, ISNULL(n.alcance, N''), CASE WHEN n.estado = N'Stand By' THEN 1 ELSE 0 END
  FROM campos c LEFT JOIN apih.iniciativas n ON n.id = LEFT(c.ini, 100) COLLATE Latin1_General_BIN2;
END
GO
CREATE OR ALTER TRIGGER apih.tr_iniciativas_tramites ON apih.iniciativas AFTER INSERT, UPDATE, DELETE AS
BEGIN
  SET NOCOUNT ON;
  UPDATE r SET libre = CASE WHEN i.id IS NULL THEN 1 ELSE 0 END, sb = CASE WHEN i.estado = N'Stand By' THEN 1 ELSE 0 END, areas = ISNULL(i.alcance, N'')
  FROM apih.tramites r
  JOIN (SELECT id FROM inserted UNION SELECT id FROM deleted) x ON x.id = r.ini
  LEFT JOIN apih.iniciativas i ON i.id = r.ini
  WHERE r.libre <> CASE WHEN i.id IS NULL THEN 1 ELSE 0 END OR r.sb <> CASE WHEN i.estado = N'Stand By' THEN 1 ELSE 0 END OR r.areas <> ISNULL(i.alcance, N'');
END
GO
CREATE OR ALTER TRIGGER apih.tr_tramites_palabras ON apih.tramites AFTER INSERT, DELETE AS
BEGIN
  SET NOCOUNT ON;
  DELETE p FROM apih.tramites_palabras p JOIN deleted d ON d.num = p.num;
  INSERT INTO apih.tramites_palabras (palabra, num)
  SELECT w.palabra, i.num FROM inserted i CROSS APPLY apih.palabras(i.busca) w;
END
GO
UPDATE apih.registros SET datos = datos WHERE lista IN (N'APIH_Decisiones', N'APIH_Cambios', N'APIH_Compromisos', N'APIH_Comites');
GO
CREATE VIEW apih.v_tramites_resumen WITH SCHEMABINDING AS
SELECT clase, alcance, comun, libre, areas, sb, tipo, estado, abierto, fkpi, COUNT_BIG(*) AS n FROM apih.tramites GROUP BY clase, alcance, comun, libre, areas, sb, tipo, estado, abierto, fkpi;
GO
CREATE UNIQUE CLUSTERED INDEX ix_v_tramites_resumen ON apih.v_tramites_resumen (clase, alcance, comun, libre, areas, sb, tipo, estado, abierto, fkpi);
