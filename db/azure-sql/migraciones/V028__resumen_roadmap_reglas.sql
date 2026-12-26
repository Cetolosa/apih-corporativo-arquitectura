-- Análisis, reglas de dependencias y roadmap desde el resumen: predecesoras, desde cuándo está en la fase y datos que le faltan a una propuesta.
ALTER TABLE apih.iniciativa_resumen ADD deps nvarchar(max) NOT NULL CONSTRAINT df_res_deps DEFAULT N'', desde date NULL, sin_sponsor bit NOT NULL CONSTRAINT df_res_sponsor DEFAULT 0, sin_bc bit NOT NULL CONSTRAINT df_res_bc DEFAULT 0;
GO
CREATE INDEX ix_res_deps ON apih.iniciativa_resumen (id) WHERE es_prop = 0 AND hecho = 0;
-- se recalculan los resúmenes que ya existían
INSERT INTO apih.resumen_pendiente (id) SELECT i.id FROM apih.iniciativas i WHERE NOT EXISTS (SELECT 1 FROM apih.resumen_pendiente p WHERE p.id = i.id);
