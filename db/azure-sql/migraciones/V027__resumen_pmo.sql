-- Análisis, reglas PMO desde el resumen: línea base, última actualización y fecha de revisión del estado.
ALTER TABLE apih.iniciativa_resumen ADD base_pres float NOT NULL CONSTRAINT df_res_base DEFAULT 0, base_ini date NULL, base_fin date NULL, act date NULL, est_rev date NULL;
GO
-- se recalculan los resúmenes que ya existían
INSERT INTO apih.resumen_pendiente (id) SELECT i.id FROM apih.iniciativas i WHERE NOT EXISTS (SELECT 1 FROM apih.resumen_pendiente p WHERE p.id = i.id);
