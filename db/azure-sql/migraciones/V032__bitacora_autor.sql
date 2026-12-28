-- apih_cielo acotado: las actualizaciones semanales que ha escrito una persona (insignia) sin recorrer la bitácora.
CREATE INDEX ix_bitacora_autor ON apih.bitacora (autor, tipo);
