-- Indicadores (Inicio, resumen ejecutivo, Análisis): suman sobre toda la cartera; el índice de columnas lee solo las que usan y en lotes.
CREATE NONCLUSTERED COLUMNSTORE INDEX ix_res_columnas ON apih.iniciativa_resumen
  (id, lista, es_prop, estado, fase, rag, prioridad, hecho, moneda, presupuesto, gastado, beneficio, lider, fin_plan, sube, fc, fin_real, cuenta_atraso);
CREATE NONCLUSTERED COLUMNSTORE INDEX ix_hitos_columnas ON apih.hitos (id, ini, completado, fecha);
