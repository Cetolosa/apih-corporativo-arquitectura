-- Tenedores por proyecto para «Salón de chefs» y la meta del equipo. La semana en curso cambia con el día: lo recalcula la tarea diaria.
-- h_on0..7 y h_off0..7: las ocho semanas, de la más antigua a la actual.
CREATE TABLE apih.tenedores (
  id nvarchar(100) COLLATE Latin1_General_BIN2 NOT NULL CONSTRAINT pk_tenedores PRIMARY KEY,
  con tinyint NOT NULL, sin tinyint NOT NULL, lleno bit NOT NULL,
  h_on0 tinyint NOT NULL, h_on1 tinyint NOT NULL, h_on2 tinyint NOT NULL, h_on3 tinyint NOT NULL, h_on4 tinyint NOT NULL, h_on5 tinyint NOT NULL, h_on6 tinyint NOT NULL, h_on7 tinyint NOT NULL,
  h_off0 tinyint NOT NULL, h_off1 tinyint NOT NULL, h_off2 tinyint NOT NULL, h_off3 tinyint NOT NULL, h_off4 tinyint NOT NULL, h_off5 tinyint NOT NULL, h_off6 tinyint NOT NULL, h_off7 tinyint NOT NULL
);
CREATE TABLE apih.tenedores_pendiente (id nvarchar(100) COLLATE Latin1_General_BIN2 NOT NULL CONSTRAINT pk_tenedores_pendiente PRIMARY KEY);
-- día para el que vale el resumen completo; NULL: todavía no vale (hasta la próxima tarea diaria)
CREATE TABLE apih.tenedores_estado (hoy date NULL);
INSERT INTO apih.tenedores_estado (hoy) VALUES (NULL);
GO
CREATE OR ALTER TRIGGER apih.tr_registros_tenedores ON apih.registros AFTER INSERT, UPDATE, DELETE AS
BEGIN
  SET NOCOUNT ON;
  INSERT INTO apih.tenedores_pendiente (id)
  SELECT DISTINCT y.ref FROM (
    SELECT CONVERT(nvarchar(100), CASE WHEN x.lista = N'APIH_Proyectos' THEN x.id
        WHEN ISJSON(SUBSTRING(x.datos, 4, 2147483647)) = 1 THEN JSON_VALUE(SUBSTRING(x.datos, 4, 2147483647), '$.ini') END) COLLATE Latin1_General_BIN2 AS ref
    FROM (SELECT lista, id, datos FROM inserted UNION ALL SELECT lista, id, datos FROM deleted) x
    WHERE x.lista IN (N'APIH_Proyectos', N'APIH_Hitos', N'APIH_Riesgos', N'APIH_Compromisos', N'APIH_Cambios', N'APIH_Bitacora')) y
  WHERE y.ref <> N'' AND NOT EXISTS (SELECT 1 FROM apih.tenedores_pendiente p WHERE p.id = y.ref);
  -- la configuración general o las tolerancias propias cambian las cifras de muchos proyectos: deja de valer hasta recalcular todo
  IF EXISTS (SELECT 1 FROM (SELECT id FROM inserted WHERE lista = N'APIH_Config' UNION SELECT id FROM deleted WHERE lista = N'APIH_Config') c WHERE c.id = N'cfg')
    OR EXISTS (
      SELECT 1 FROM (SELECT id, datos FROM inserted WHERE lista = N'APIH_Config' AND id LIKE N'cfgU:%') n
      FULL OUTER JOIN (SELECT id, datos FROM deleted WHERE lista = N'APIH_Config' AND id LIKE N'cfgU:%') v ON v.id = n.id
      CROSS APPLY (VALUES (CASE WHEN ISJSON(SUBSTRING(n.datos, 4, 2147483647)) = 1 THEN SUBSTRING(n.datos, 4, 2147483647) ELSE N'{}' END,
                           CASE WHEN ISJSON(SUBSTRING(v.datos, 4, 2147483647)) = 1 THEN SUBSTRING(v.datos, 4, 2147483647) ELSE N'{}' END)) j (n, v)
      WHERE ISNULL(JSON_VALUE(j.n, '$.v.cfg.tolDesv'), N'') <> ISNULL(JSON_VALUE(j.v, '$.v.cfg.tolDesv'), N'')
         OR ISNULL(JSON_VALUE(j.n, '$.v.cfg.umbralCritico'), N'') <> ISNULL(JSON_VALUE(j.v, '$.v.cfg.umbralCritico'), N''))
    UPDATE apih.tenedores_estado SET hoy = NULL;
END
