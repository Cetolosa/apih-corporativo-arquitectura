-- Operaciones ya aplicadas (cabecera x-apih-op): una respuesta perdida y reenviada no se guarda dos veces, aunque haya varias réplicas o un reinicio.
-- Los permisos de la API vienen del GRANT sobre el esquema apih (V004).
IF OBJECT_ID(N'apih.operaciones') IS NULL
  CREATE TABLE apih.operaciones (email nvarchar(200) NOT NULL, op nvarchar(80) NOT NULL, creada datetime2(3) NOT NULL CONSTRAINT df_operaciones_creada DEFAULT SYSUTCDATETIME(), CONSTRAINT pk_operaciones PRIMARY KEY (email, op));
GO
