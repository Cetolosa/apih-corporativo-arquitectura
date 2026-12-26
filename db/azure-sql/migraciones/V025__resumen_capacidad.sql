-- Capacidad desde el resumen: inicio para la carga y puntaje de priorización sin el factor del líder ni el retorno (NULL: sin evaluación completa).
ALTER TABLE apih.iniciativa_resumen ADD cap_ini date NULL, pun_base float NULL;
GO
CREATE INDEX ix_res_capacidad ON apih.iniciativa_resumen (es_prop, lider) INCLUDE (lista, estado, fase, rag, hecho, cap_ini, fin_plan, fc, sube, pun_base, beneficio, presupuesto);
-- se recalculan los resúmenes que ya existían
INSERT INTO apih.resumen_pendiente (id) SELECT i.id FROM apih.iniciativas i WHERE NOT EXISTS (SELECT 1 FROM apih.resumen_pendiente p WHERE p.id = i.id);
