-- Hoja de ruta desde el resumen: marca de prioritaria y nivel de atención, con índice solo sobre las marcadas.
ALTER TABLE apih.iniciativa_resumen ADD prioritaria bit NOT NULL CONSTRAINT df_res_prioritaria DEFAULT 0, atencion nvarchar(200) COLLATE Latin1_General_BIN2 NOT NULL CONSTRAINT df_res_atencion DEFAULT N'';
GO
CREATE INDEX ix_res_prioritaria ON apih.iniciativa_resumen (id) INCLUDE (atencion, estado) WHERE prioritaria = 1;
-- se recalculan los resúmenes que ya existían
INSERT INTO apih.resumen_pendiente (id) SELECT i.id FROM apih.iniciativas i WHERE NOT EXISTS (SELECT 1 FROM apih.resumen_pendiente p WHERE p.id = i.id);
