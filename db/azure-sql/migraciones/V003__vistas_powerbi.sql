-- Vistas de lectura para Power BI (esquema `bi`). Solo lectura sobre los registros, sin pasar por la API.
-- Contienen montos: se conceden únicamente al grupo que TI designe (ver V004). Power BI las consume por DirectQuery/Import con identidad Entra.
IF SCHEMA_ID('bi') IS NULL EXEC('CREATE SCHEMA bi');
GO
CREATE OR ALTER VIEW bi.iniciativas AS
SELECT r.lista, r.id, r.actualizado, r.area,
       j.titulo, j.tipo, j.estado, j.fase, j.rag, j.prioridad, j.lider, j.sponsor, j.negocio, j.categoria, j.moneda,
       j.avance, j.presupuesto, j.gastado, j.beneficio, j.ahorroReal AS ahorro_real,
       TRY_CONVERT(date, j.inicioPlan) AS inicio_plan, TRY_CONVERT(date, j.finPlan) AS fin_plan, TRY_CONVERT(date, j.finEst) AS fin_estimado,
       TRY_CONVERT(date, j.inicioReal) AS inicio_real, TRY_CONVERT(date, j.finReal) AS fin_real, TRY_CONVERT(date, j.creada) AS creada, TRY_CONVERT(date, j.actualizada) AS actualizada
FROM apih.registros r
CROSS APPLY OPENJSON(STUFF(r.datos, 1, 3, N'')) WITH (
  titulo nvarchar(200), tipo nvarchar(20), estado nvarchar(30), fase nvarchar(40), rag nvarchar(10), prioridad nvarchar(20), lider nvarchar(200), sponsor nvarchar(200), negocio nvarchar(200),
  categoria nvarchar(100), moneda nvarchar(10), avance decimal(9,2), presupuesto decimal(19,2), gastado decimal(19,2), beneficio decimal(19,2), ahorroReal decimal(19,2),
  inicioPlan nvarchar(10), finPlan nvarchar(10), finEst nvarchar(10), inicioReal nvarchar(10), finReal nvarchar(10), creada nvarchar(10), actualizada nvarchar(10)) j
WHERE r.lista IN ('APIH_Proyectos','APIH_Propuestas') AND SUBSTRING(r.datos, 4, 1) = '{';
GO
CREATE OR ALTER VIEW bi.hitos AS
SELECT r.id, j.ini AS iniciativa, j.nombre, j.fase, j.resp AS responsable, TRY_CONVERT(date, j.fecha) AS fecha, CAST(CASE WHEN j.completado = 'true' THEN 1 ELSE 0 END AS bit) AS completado,
       TRY_CONVERT(date, j.fechaReal) AS fecha_real, r.actualizado
FROM apih.registros r CROSS APPLY OPENJSON(STUFF(r.datos, 1, 3, N'')) WITH (ini nvarchar(40), nombre nvarchar(200), fase nvarchar(40), resp nvarchar(200), fecha nvarchar(10), completado nvarchar(5), fechaReal nvarchar(10)) j
WHERE r.lista = 'APIH_Hitos' AND SUBSTRING(r.datos, 4, 1) = '{';
GO
CREATE OR ALTER VIEW bi.riesgos AS
SELECT r.id, j.ini AS iniciativa, j.[desc] AS descripcion, j.cat AS categoria, j.estado, j.dueno, j.prob AS probabilidad, j.imp AS impacto, j.prob * j.imp AS exposicion,
       TRY_CONVERT(date, j.fIdent) AS identificado, TRY_CONVERT(date, j.fRev) AS revision, r.actualizado
FROM apih.registros r CROSS APPLY OPENJSON(STUFF(r.datos, 1, 3, N'')) WITH (ini nvarchar(40), [desc] nvarchar(500), cat nvarchar(60), estado nvarchar(30), dueno nvarchar(200), prob int, imp int, fIdent nvarchar(10), fRev nvarchar(10)) j
WHERE r.lista = 'APIH_Riesgos' AND SUBSTRING(r.datos, 4, 1) = '{';
GO
CREATE OR ALTER VIEW bi.decisiones AS
SELECT r.id, j.ini AS iniciativa, j.titulo, j.tipo, j.estado, j.solicita, TRY_CONVERT(date, j.limite) AS limite, r.actualizado
FROM apih.registros r CROSS APPLY OPENJSON(STUFF(r.datos, 1, 3, N'')) WITH (ini nvarchar(40), titulo nvarchar(300), tipo nvarchar(40), estado nvarchar(30), solicita nvarchar(200), limite nvarchar(10)) j
WHERE r.lista = 'APIH_Decisiones' AND SUBSTRING(r.datos, 4, 1) = '{';
GO
CREATE OR ALTER VIEW bi.cambios AS
SELECT r.id, j.ini AS iniciativa, j.tipo, j.estado, j.solicita, j.aprobador, TRY_CONVERT(date, j.creada) AS creada, TRY_CONVERT(date, j.fDec) AS resuelta, r.actualizado
FROM apih.registros r CROSS APPLY OPENJSON(STUFF(r.datos, 1, 3, N'')) WITH (ini nvarchar(40), tipo nvarchar(40), estado nvarchar(30), solicita nvarchar(200), aprobador nvarchar(200), creada nvarchar(10), fDec nvarchar(10)) j
WHERE r.lista = 'APIH_Cambios' AND SUBSTRING(r.datos, 4, 1) = '{';
GO
CREATE OR ALTER VIEW bi.auditoria AS
SELECT n, ts, email, accion, lista, id_registro, area, toco_montos, campos FROM apih.auditoria;
GO
