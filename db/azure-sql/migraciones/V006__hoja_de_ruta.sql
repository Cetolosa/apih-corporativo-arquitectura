-- Hoja de ruta de iniciativas prioritarias: campos nuevos en el catálogo (marca, nivel de atención y texto de la lámina).
SET NOCOUNT ON;
INSERT INTO apih.campos_permitidos(lista,campo)
SELECT v.lista, v.campo FROM (VALUES
(N'APIH_Proyectos',N'prioritaria'), (N'APIH_Proyectos',N'atencion'), (N'APIH_Proyectos',N'ruta'),
(N'APIH_Propuestas',N'prioritaria'), (N'APIH_Propuestas',N'atencion'), (N'APIH_Propuestas',N'ruta')) v(lista,campo)
WHERE NOT EXISTS (SELECT 1 FROM apih.campos_permitidos c WHERE c.lista = v.lista AND c.campo = v.campo);
GO
