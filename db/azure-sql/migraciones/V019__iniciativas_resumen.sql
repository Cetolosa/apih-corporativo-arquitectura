-- Resumen guardado por iniciativa para leer la tabla por página. Lo calcula la aplicación dentro de la misma transacción del guardado;
-- apih.resumen_pendiente lo marcan disparadores, así ningún cambio queda sin recalcular. Mientras haya pendientes, la lectura usa el cálculo completo.
CREATE TABLE apih.iniciativa_resumen (
  id           nvarchar(100) COLLATE Latin1_General_BIN2 NOT NULL CONSTRAINT pk_iniciativa_resumen PRIMARY KEY,
  lista        nvarchar(40)  NOT NULL,
  titulo_orden nvarchar(400) COLLATE Latin1_General_BIN2 NOT NULL,
  lider        nvarchar(200) COLLATE Latin1_General_BIN2 NOT NULL,
  tini         nvarchar(200) COLLATE Latin1_General_BIN2 NOT NULL,
  fase         nvarchar(100) COLLATE Latin1_General_BIN2 NOT NULL,
  estado       nvarchar(40)  COLLATE Latin1_General_BIN2 NOT NULL,
  rag          nvarchar(40)  COLLATE Latin1_General_BIN2 NOT NULL,
  prioridad    nvarchar(40)  COLLATE Latin1_General_BIN2 NOT NULL,
  fase_n int NOT NULL, estado_n int NOT NULL, rag_n int NOT NULL, prio_n int NOT NULL,
  es_prop bit NOT NULL, hecho bit NOT NULL,
  avance float NOT NULL, afase float NOT NULL, listos int NOT NULL, total_hitos int NOT NULL, hitos_r float NOT NULL,
  prox_id      nvarchar(100) NULL, prox_nombre nvarchar(400) NULL, prox_fecha nvarchar(40) NULL,
  fc           date NULL,          -- fin proyectado sin contar el día de hoy
  sube         bit NOT NULL,       -- viva y con trabajo pendiente: el fin proyectado no puede quedar antes de hoy
  fin_plan     date NULL,
  inicio       nvarchar(40) COLLATE Latin1_General_BIN2 NOT NULL,
  fin          nvarchar(40) COLLATE Latin1_General_BIN2 NOT NULL,
  presupuesto float NOT NULL, gastado float NOT NULL, moneda nvarchar(3) NOT NULL,
  texto        nvarchar(max) NOT NULL   -- donde busca el filtro de texto
);
CREATE INDEX ix_res_titulo ON apih.iniciativa_resumen (titulo_orden, id);
CREATE INDEX ix_res_lider ON apih.iniciativa_resumen (lider, id);
CREATE INDEX ix_res_fase ON apih.iniciativa_resumen (fase_n, id);
CREATE INDEX ix_res_estado ON apih.iniciativa_resumen (estado_n, id);
CREATE INDEX ix_res_rag ON apih.iniciativa_resumen (rag_n, id);
CREATE INDEX ix_res_prio ON apih.iniciativa_resumen (prio_n, id);
CREATE INDEX ix_res_avance ON apih.iniciativa_resumen (avance, id);
CREATE INDEX ix_res_afase ON apih.iniciativa_resumen (afase, id);
CREATE INDEX ix_res_hitos ON apih.iniciativa_resumen (hitos_r, id);
CREATE INDEX ix_res_inicio ON apih.iniciativa_resumen (inicio, id);
CREATE INDEX ix_res_fin ON apih.iniciativa_resumen (fin, id);
CREATE INDEX ix_res_presupuesto ON apih.iniciativa_resumen (presupuesto, id);
CREATE INDEX ix_res_totales ON apih.iniciativa_resumen (es_prop, moneda) INCLUDE (presupuesto, gastado, hecho, lider);
CREATE TABLE apih.resumen_palabras (
  palabra nvarchar(60)  COLLATE Latin1_General_BIN2 NOT NULL,
  id      nvarchar(100) COLLATE Latin1_General_BIN2 NOT NULL,
  CONSTRAINT pk_resumen_palabras PRIMARY KEY (palabra, id)
);
CREATE INDEX ix_resumen_palabras_id ON apih.resumen_palabras (id, palabra);
CREATE TABLE apih.resumen_pendiente (id nvarchar(100) COLLATE Latin1_General_BIN2 NOT NULL CONSTRAINT pk_resumen_pendiente PRIMARY KEY);
CREATE TABLE apih.resumen_config (fases nvarchar(max) NOT NULL);
GO
CREATE OR ALTER TRIGGER apih.tr_resumen_palabras ON apih.iniciativa_resumen AFTER INSERT, DELETE AS
BEGIN
  SET NOCOUNT ON;
  DELETE p FROM apih.resumen_palabras p JOIN deleted d ON d.id = p.id;
  INSERT INTO apih.resumen_palabras (palabra, id) SELECT w.palabra, i.id FROM inserted i CROSS APPLY apih.palabras(i.texto) w;
END
GO
-- se marca desde el registro, no desde apih.iniciativas: esa copia solo cambia si cambian sus columnas, y el resumen depende de más campos
CREATE OR ALTER TRIGGER apih.tr_registros_resumen ON apih.registros AFTER INSERT, UPDATE, DELETE AS
BEGIN
  SET NOCOUNT ON;
  INSERT INTO apih.resumen_pendiente (id)
  SELECT x.id FROM (
    SELECT id COLLATE Latin1_General_BIN2 AS id FROM inserted WHERE lista IN (N'APIH_Proyectos', N'APIH_Propuestas')
    UNION SELECT id COLLATE Latin1_General_BIN2 FROM deleted WHERE lista IN (N'APIH_Proyectos', N'APIH_Propuestas')) x
  WHERE NOT EXISTS (SELECT 1 FROM apih.resumen_pendiente p WHERE p.id = x.id);
END
GO
CREATE OR ALTER TRIGGER apih.tr_hitos_resumen_ini ON apih.hitos AFTER INSERT, DELETE AS
BEGIN
  SET NOCOUNT ON;
  INSERT INTO apih.resumen_pendiente (id)
  SELECT x.ini FROM (SELECT ini FROM inserted UNION SELECT ini FROM deleted) x
  WHERE x.ini <> N'' AND EXISTS (SELECT 1 FROM apih.iniciativas i WHERE i.id = x.ini) AND NOT EXISTS (SELECT 1 FROM apih.resumen_pendiente p WHERE p.id = x.ini);
END
GO
-- iniciativas que ya existían: quedan pendientes y se calculan por tandas
INSERT INTO apih.resumen_pendiente (id) SELECT id FROM apih.iniciativas;
