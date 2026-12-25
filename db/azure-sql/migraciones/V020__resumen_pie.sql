-- Cifras del pie de la tabla de Iniciativas: beneficio y si la iniciativa puede contar como atrasada (viva y en fases de ejecución; la tolerancia se aplica al consultar).
ALTER TABLE apih.iniciativa_resumen ADD beneficio float NOT NULL CONSTRAINT df_res_beneficio DEFAULT 0, cuenta_atraso bit NOT NULL CONSTRAINT df_res_cuenta_atraso DEFAULT 0;
GO
DROP INDEX ix_res_totales ON apih.iniciativa_resumen;
CREATE INDEX ix_res_totales ON apih.iniciativa_resumen (es_prop, moneda) INCLUDE (presupuesto, gastado, beneficio, avance, hecho, lider, cuenta_atraso, sube, fc, fin_plan);
-- se recalculan los resúmenes que ya existían
INSERT INTO apih.resumen_pendiente (id) SELECT i.id FROM apih.iniciativas i WHERE NOT EXISTS (SELECT 1 FROM apih.resumen_pendiente p WHERE p.id = i.id);
