-- Lo que cuelga de una iniciativa (incluida la bitácora) toma su alcance vigente; lo que apunta a una inexistente queda restringido.
SET NOCOUNT ON;
UPDATE h SET area = ISNULL(p.area, N'@__huerfano')
  FROM apih.registros h
  CROSS APPLY (SELECT CASE WHEN ISJSON(STUFF(h.datos, 1, 3, N'')) = 1 THEN JSON_VALUE(STUFF(h.datos, 1, 3, N''), '$.ini') END AS ini) j
  LEFT JOIN apih.registros p ON p.lista IN (N'APIH_Proyectos', N'APIH_Propuestas') AND p.id = j.ini
 WHERE h.lista IN (N'APIH_Hitos', N'APIH_Riesgos', N'APIH_Decisiones', N'APIH_Compromisos', N'APIH_Cambios', N'APIH_Documentos', N'APIH_Notas', N'APIH_Bitacora')
   AND j.ini <> N'';
UPDATE apih.registros SET area = N'@__huerfano'
 WHERE lista = N'APIH_Bitacora' AND area IS NULL
   AND CASE WHEN ISJSON(STUFF(datos, 1, 3, N'')) = 1 THEN
         CASE WHEN JSON_VALUE(STUFF(datos, 1, 3, N''), '$.texto') LIKE N'Proyecto eliminada: %' OR JSON_VALUE(STUFF(datos, 1, 3, N''), '$.texto') LIKE N'Propuesta eliminada: %' THEN 1 END END = 1;
GO
