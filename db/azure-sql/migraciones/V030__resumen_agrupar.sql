-- Iniciativas agrupadas por página: la categoría y el avance registrado (el que promedia la cabecera de cada grupo).
ALTER TABLE apih.iniciativa_resumen ADD categoria nvarchar(100) COLLATE Latin1_General_BIN2 NOT NULL CONSTRAINT df_res_categoria DEFAULT N'', avance_reg float NOT NULL CONSTRAINT df_res_avance_reg DEFAULT 0;
GO
-- se recalculan los resúmenes que ya existían
INSERT INTO apih.resumen_pendiente (id) SELECT i.id FROM apih.iniciativas i WHERE NOT EXISTS (SELECT 1 FROM apih.resumen_pendiente p WHERE p.id = i.id);
