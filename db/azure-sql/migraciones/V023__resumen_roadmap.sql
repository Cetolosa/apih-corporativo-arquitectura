-- Roadmap: los totales por carril y por trimestre se agregan sobre este índice, sin leer el texto de búsqueda ni el resto de la fila.
CREATE INDEX ix_res_roadmap ON apih.iniciativa_resumen (es_prop, estado) INCLUDE (hecho, area, lider, fase, sube, fc, presupuesto, moneda);
