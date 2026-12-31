-- La antigüedad del avance se cuenta desde el último informe semanal (ultimoInforme, que solo pone la API), no desde cualquier edición.
-- Los informes anteriores están en la bitácora: se copia la fecha del último a cada proyecto.
UPDATE p
   SET p.datos = N'p1.' + JSON_MODIFY(STUFF(p.datos, 1, 3, N''), '$.ultimoInforme', b.f),
       p.actualizado = SYSUTCDATETIME()
  FROM apih.registros p
  JOIN (SELECT j.ini, MAX(LEFT(j.ts, 10)) AS f
          FROM apih.registros r
         CROSS APPLY OPENJSON(CASE WHEN ISJSON(STUFF(r.datos, 1, 3, N'')) = 1 THEN STUFF(r.datos, 1, 3, N'') ELSE N'{}' END)
               WITH (ini nvarchar(100), tipo nvarchar(60), texto nvarchar(max), ts nvarchar(30)) j
         WHERE r.lista = N'APIH_Bitacora' AND j.tipo = N'Actualización' AND j.texto LIKE N'Actualización semanal%'
           AND TRY_CONVERT(date, LEFT(j.ts, 10), 23) IS NOT NULL
         GROUP BY j.ini) b
    ON b.ini COLLATE DATABASE_DEFAULT = p.id COLLATE DATABASE_DEFAULT
 WHERE p.lista = N'APIH_Proyectos' AND ISJSON(STUFF(p.datos, 1, 3, N'')) = 1;
GO
-- el calendario filtra las entregas por nombre de fase (la metodología admite fases propias), ya no por su número de catálogo
CREATE INDEX ix_res_entrega ON apih.iniciativa_resumen (hecho, fc) INCLUDE (sube, fase_n, lista, fase) WITH (DROP_EXISTING = ON);
GO
-- cambia lo que guarda la columna `act`: se recalculan los resúmenes que ya existían
INSERT INTO apih.resumen_pendiente (id) SELECT i.id FROM apih.iniciativas i WHERE NOT EXISTS (SELECT 1 FROM apih.resumen_pendiente p WHERE p.id = i.id);
