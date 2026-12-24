-- APIH Corporativo · esquema base (Azure SQL). Las migraciones son la única forma de cambiar la base: nada se modifica a mano.
IF SCHEMA_ID('apih') IS NULL EXEC('CREATE SCHEMA apih');
GO
-- Cada registro conserva el formato de la aplicación: 'p1.' + JSON. La versión de la fila es `actualizado` (control de concurrencia optimista).
CREATE TABLE apih.registros (
  lista          nvarchar(40)  NOT NULL,
  id             nvarchar(100) NOT NULL,
  datos          nvarchar(max) NOT NULL,
  actualizado    datetime2(3)  NOT NULL CONSTRAINT df_registros_act DEFAULT SYSUTCDATETIME(),
  modificado_por nvarchar(200) NULL,
  area           nvarchar(400) NULL,
  propietario    nvarchar(200) NULL,
  CONSTRAINT pk_registros PRIMARY KEY (lista, id),
  CONSTRAINT ck_registros_datos CHECK (datos LIKE 'p1.%')
);
CREATE INDEX ix_registros_actualizado ON apih.registros (actualizado DESC) INCLUDE (lista, id);
GO
CREATE TABLE apih.perfiles (
  email      nvarchar(200) NOT NULL CONSTRAINT pk_perfiles PRIMARY KEY,
  nombre     nvarchar(200) NULL,
  rol        nvarchar(10)  NOT NULL,
  app_rol    nvarchar(20)  NOT NULL,
  areas      nvarchar(max) NOT NULL CONSTRAINT df_perfiles_areas DEFAULT '[]',
  ve_todo    bit NOT NULL CONSTRAINT df_perfiles_vt DEFAULT 0,
  ve_montos  bit NOT NULL CONSTRAINT df_perfiles_vm DEFAULT 0,
  gobierna   bit NOT NULL CONSTRAINT df_perfiles_g DEFAULT 0,
  activo     bit NOT NULL CONSTRAINT df_perfiles_a DEFAULT 1,
  cargo      nvarchar(200) NOT NULL CONSTRAINT df_perfiles_c DEFAULT '',
  capacidad  int NULL,
  proyectos  nvarchar(max) NOT NULL CONSTRAINT df_perfiles_p DEFAULT '[]',
  pendiente  bit NOT NULL CONSTRAINT df_perfiles_pe DEFAULT 0,
  solicitado datetime2(3) NULL,
  CONSTRAINT ck_perfiles_rol CHECK (rol IN ('admin','editor','lector')),
  CONSTRAINT ck_perfiles_app_rol CHECK (app_rol IN ('Administra','Responsable','Colaborador','Invitado')),
  CONSTRAINT ck_perfiles_admin CHECK ((rol = 'admin' AND app_rol = 'Administra') OR (rol <> 'admin' AND app_rol <> 'Administra')),
  CONSTRAINT ck_perfiles_email CHECK (email = LOWER(email)),
  CONSTRAINT ck_perfiles_areas CHECK (ISJSON(areas) = 1 AND ISJSON(proyectos) = 1)
);
GO
CREATE TABLE apih.auditoria (
  n           bigint IDENTITY(1,1) NOT NULL CONSTRAINT pk_auditoria PRIMARY KEY,
  ts          datetime2(3) NOT NULL CONSTRAINT df_auditoria_ts DEFAULT SYSUTCDATETIME(),
  email       nvarchar(200) NULL,
  accion      nvarchar(20) NOT NULL,
  lista       nvarchar(40) NULL,
  id_registro nvarchar(100) NULL,
  area        nvarchar(400) NULL,
  toco_montos bit NOT NULL CONSTRAINT df_auditoria_tm DEFAULT 0,
  campos      nvarchar(max) NULL,
  CONSTRAINT ck_auditoria_campos CHECK (campos IS NULL OR ISJSON(campos) = 1)
);
CREATE INDEX ix_auditoria_registro ON apih.auditoria (lista, id_registro, n DESC);
CREATE INDEX ix_auditoria_ts ON apih.auditoria (ts DESC);
GO
CREATE TABLE apih.claves_monto (clave nvarchar(80) NOT NULL CONSTRAINT pk_claves_monto PRIMARY KEY);
CREATE TABLE apih.campos_permitidos (lista nvarchar(40) NOT NULL, campo nvarchar(80) NOT NULL, CONSTRAINT pk_campos_permitidos PRIMARY KEY (lista, campo));
CREATE TABLE apih.dominios (dominio nvarchar(200) NOT NULL CONSTRAINT pk_dominios PRIMARY KEY, CONSTRAINT ck_dominios CHECK (dominio = LOWER(dominio)));
CREATE TABLE apih.sesion_como (admin nvarchar(200) NOT NULL CONSTRAINT pk_sesion_como PRIMARY KEY, como nvarchar(200) NOT NULL, hasta datetime2(3) NOT NULL);
GO
