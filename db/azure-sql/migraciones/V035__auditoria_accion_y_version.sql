-- Etiquetas de auditoría como «usuario: Colaborador (inactivo)» no caben en 20 caracteres.
ALTER TABLE apih.auditoria ALTER COLUMN accion nvarchar(80) NOT NULL;
GO
-- La API comprueba en /listo que la base tenga las migraciones que necesita. Su identidad solo tiene permisos sobre el esquema apih; la tabla de control (dbo,
-- creada por tools/migrar.mjs) guarda nombres y huellas, sin datos del negocio. Se concede a public para no depender del nombre de la identidad.
GRANT SELECT ON dbo.__apih_migraciones TO public;
GO
