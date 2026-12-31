-- apih_nota_guardar marca `edit` al editar una nota y el campo faltaba en el catálogo: la primera edición se rechazaba.
INSERT INTO apih.campos_permitidos(lista,campo)
SELECT v.lista, v.campo FROM (VALUES (N'APIH_Notas',N'edit')) v(lista,campo)
 WHERE NOT EXISTS (SELECT 1 FROM apih.campos_permitidos c WHERE c.lista = v.lista AND c.campo = v.campo);
GO
