-- Resumen ejecutivo: fecha real de término, para contar los proyectos cerrados hace poco.
ALTER TABLE apih.iniciativa_resumen ADD fin_real date NULL;
GO
-- se recalculan los resúmenes que ya existían
INSERT INTO apih.resumen_pendiente (id) SELECT i.id FROM apih.iniciativas i WHERE NOT EXISTS (SELECT 1 FROM apih.resumen_pendiente p WHERE p.id = i.id);
