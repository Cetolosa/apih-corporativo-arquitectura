-- La solicitud de cambio guarda la moneda del presupuesto propuesto (I06): el catálogo de campos debe admitirla.
INSERT INTO apih.campos_permitidos(lista,campo)
SELECT v.lista, v.campo FROM (VALUES (N'APIH_Cambios',N'moneda')) v(lista,campo)
 WHERE NOT EXISTS (SELECT 1 FROM apih.campos_permitidos c WHERE c.lista = v.lista AND c.campo = v.campo);
GO
