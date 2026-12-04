-- Estado final de proyecto: «Completado» pasa a llamarse «Finalizado». Convierte los datos existentes (la API normaliza además cualquier entrada antigua).
UPDATE apih.registros
   SET datos = N'p1.' + JSON_MODIFY(STUFF(datos, 1, 3, N''), '$.estado', N'Finalizado'),
       actualizado = SYSUTCDATETIME()
 WHERE lista = N'APIH_Proyectos'
   AND CASE WHEN ISJSON(STUFF(datos, 1, 3, N'')) = 1 THEN JSON_VALUE(STUFF(datos, 1, 3, N''), '$.estado') END = N'Completado';
GO
