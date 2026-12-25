-- Gantt y Fases por página: orden por grupo (área o fase) e inicio. El área ordena como en pantalla (sin distinguir mayúsculas ni separar acentos).
ALTER TABLE apih.iniciativa_resumen ADD area nvarchar(400) COLLATE Latin1_General_100_CI_AS NOT NULL CONSTRAINT df_res_area DEFAULT N'';
GO
CREATE INDEX ix_res_crono_area ON apih.iniciativa_resumen (area, inicio, id);
CREATE INDEX ix_res_crono_fase ON apih.iniciativa_resumen (fase_n, inicio, id);
-- se recalculan los resúmenes que ya existían
INSERT INTO apih.resumen_pendiente (id) SELECT i.id FROM apih.iniciativas i WHERE NOT EXISTS (SELECT 1 FROM apih.resumen_pendiente p WHERE p.id = i.id);
