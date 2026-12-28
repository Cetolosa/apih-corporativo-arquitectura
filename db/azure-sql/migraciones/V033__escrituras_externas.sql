-- Escrituras hechas fuera de la API (cargas, SQL a mano): no dejan auditoría. Se cuentan aquí para que la pantalla relea todo solo entonces.
-- Contador y no número de auditoría: se ve recién al confirmarse la transacción externa, aunque dure más que guardados posteriores de la API.
CREATE TABLE apih.externos (v bigint NOT NULL);
INSERT INTO apih.externos (v) VALUES (0);
GO
CREATE OR ALTER TRIGGER apih.tr_registros_externos ON apih.registros AFTER INSERT, UPDATE, DELETE AS
BEGIN
  SET NOCOUNT ON;
  IF ISNULL(APP_NAME(), N'') <> N'apih-api' AND (EXISTS (SELECT 1 FROM inserted) OR EXISTS (SELECT 1 FROM deleted))
    UPDATE apih.externos SET v = v + 1;
END
GO
CREATE OR ALTER TRIGGER apih.tr_perfiles_externos ON apih.perfiles AFTER INSERT, UPDATE, DELETE AS
BEGIN
  SET NOCOUNT ON;
  IF ISNULL(APP_NAME(), N'') <> N'apih-api' AND (EXISTS (SELECT 1 FROM inserted) OR EXISTS (SELECT 1 FROM deleted))
    UPDATE apih.externos SET v = v + 1;
END
