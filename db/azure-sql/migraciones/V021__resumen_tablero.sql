-- Conteos y avance de fase por columna del tablero sin leer las filas completas.
CREATE INDEX ix_res_tablero ON apih.iniciativa_resumen (fase_n, es_prop) INCLUDE (estado, hecho, afase, lider);
