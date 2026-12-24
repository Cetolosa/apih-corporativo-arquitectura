-- Los formularios envían «inPres» (Incluir en presentación): faltaba en el catálogo y el guardado se rechazaba.
SET NOCOUNT ON;
INSERT INTO apih.campos_permitidos(lista,campo)
SELECT v.lista, v.campo FROM (VALUES
(N'APIH_Proyectos',N'inPres'), (N'APIH_Propuestas',N'inPres'), (N'APIH_Riesgos',N'inPres'), (N'APIH_Decisiones',N'inPres')) v(lista,campo)
WHERE NOT EXISTS (SELECT 1 FROM apih.campos_permitidos c WHERE c.lista = v.lista AND c.campo = v.campo);
GO
