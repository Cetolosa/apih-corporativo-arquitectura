-- Calendario por rango de fechas: fecha de revisión de los riesgos (tabla propia, mantenida por su disparador) e índices por fecha.
CREATE TABLE apih.riesgo_revision (
  id    nvarchar(100) COLLATE Latin1_General_BIN2 NOT NULL CONSTRAINT pk_riesgo_revision PRIMARY KEY,
  fecha nvarchar(10)  COLLATE Latin1_General_BIN2 NOT NULL
);
CREATE INDEX ix_riesgo_revision_fecha ON apih.riesgo_revision (fecha, id);
GO
CREATE OR ALTER TRIGGER apih.tr_registros_revision ON apih.registros AFTER INSERT, UPDATE, DELETE AS
BEGIN
  SET NOCOUNT ON;
  IF NOT EXISTS (SELECT 1 FROM inserted WHERE lista = N'APIH_Riesgos') AND NOT EXISTS (SELECT 1 FROM deleted WHERE lista = N'APIH_Riesgos') RETURN;
  DELETE x FROM apih.riesgo_revision x
    WHERE x.id IN (SELECT id COLLATE Latin1_General_BIN2 FROM inserted WHERE lista = N'APIH_Riesgos' UNION SELECT id COLLATE Latin1_General_BIN2 FROM deleted WHERE lista = N'APIH_Riesgos');
  INSERT INTO apih.riesgo_revision (id, fecha)
    SELECT r.id, LEFT(j.f, 10) FROM inserted r
    CROSS APPLY (SELECT CASE WHEN ISJSON(STUFF(r.datos, 1, 3, N'')) = 1 THEN JSON_VALUE(STUFF(r.datos, 1, 3, N''), '$.fRev') END AS f) j
    WHERE r.lista = N'APIH_Riesgos' AND TRY_CONVERT(date, LEFT(j.f, 10), 23) IS NOT NULL;
END;
GO
INSERT INTO apih.riesgo_revision (id, fecha)
  SELECT r.id, LEFT(j.f, 10) FROM apih.registros r
  CROSS APPLY (SELECT CASE WHEN ISJSON(STUFF(r.datos, 1, 3, N'')) = 1 THEN JSON_VALUE(STUFF(r.datos, 1, 3, N''), '$.fRev') END AS f) j
  WHERE r.lista = N'APIH_Riesgos' AND TRY_CONVERT(date, LEFT(j.f, 10), 23) IS NOT NULL;
CREATE INDEX ix_res_entrega ON apih.iniciativa_resumen (hecho, fc) INCLUDE (sube, fase_n, lista);
CREATE INDEX ix_tramites_cal ON apih.tramites (clase, clave) INCLUDE (origen, reg, k, pos, id, ini, alcance, comun, areas, sb, ficha);
