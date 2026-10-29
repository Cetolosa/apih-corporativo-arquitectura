-- Permisos mínimos. Las variables $(…) las reemplaza el ejecutor de migraciones (tools/migrar.mjs) con los nombres de los principales de Entra.
--   $(IDENTIDAD_API)  identidad administrada de la API (Container App)
--   $(GRUPO_BI)       grupo de Entra con acceso de lectura a las vistas para Power BI (opcional)
IF NOT EXISTS (SELECT 1 FROM sys.database_principals WHERE name = N'$(IDENTIDAD_API)')
  CREATE USER [$(IDENTIDAD_API)] FROM EXTERNAL PROVIDER;
GO
-- La API lee y escribe solo las tablas de la aplicación; no puede cambiar el esquema ni tocar las vistas de BI.
GRANT SELECT, INSERT, UPDATE, DELETE ON SCHEMA::apih TO [$(IDENTIDAD_API)];
DENY ALTER ON SCHEMA::apih TO [$(IDENTIDAD_API)];
DENY DELETE, UPDATE ON apih.auditoria TO [$(IDENTIDAD_API)];   -- la auditoría solo se agrega: nadie la modifica desde la API
GRANT UPDATE ON apih.auditoria(campos) TO [$(IDENTIDAD_API)]; -- excepción: el servidor completa «campos» del último cambio
GO
IF '$(GRUPO_BI)' <> ''
BEGIN
  IF NOT EXISTS (SELECT 1 FROM sys.database_principals WHERE name = N'$(GRUPO_BI)') EXEC('CREATE USER [$(GRUPO_BI)] FROM EXTERNAL PROVIDER');
  EXEC('GRANT SELECT ON SCHEMA::bi TO [$(GRUPO_BI)]');
END
GO
