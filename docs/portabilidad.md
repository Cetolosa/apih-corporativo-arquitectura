# Portabilidad desde el prototipo

El prototipo (`apih-prototipo-arquitectura`) corre sobre PostgreSQL con funciones `apih_*` que hacen de API. Esta versión conserva los
**mismos nombres de comando y argumentos** (`p_*`), de modo que la SPA cambia solo en el acceso y en la capa de datos.

| Prototipo | Corporativo |
|---|---|
| Funciones `apih_*` en PostgreSQL | Comandos TypeScript en `api/src/commands/` (54), expuestos en `POST /api/v1/comandos/:nombre` |
| Políticas de acceso por fila (RLS) y disparadores | Dominio en `api/src/domain/` (visibilidad, montos, validación, auditoría) aplicado en cada solicitud |
| Vista `registros_v` | `GET /api/v1/registros` (misma forma: `id, datos, actualizado, puede_editar`) |
| Acceso por correo y contraseña propia | Microsoft Entra ID; rol por grupos |
| Transporte REST de Supabase | API propia; los errores mantienen el formato `{ message, hint, code }` |
| `settings` `apih.interno` / `apih.derivado` | `ctx.interno` / `ctx.derivado` |
| Migraciones PostgreSQL | Migraciones T-SQL (`db/azure-sql/migraciones`) |
| Cuenta nueva «pendiente de rol» | Sin grupo → 403; perfil creado en el primer ingreso |

## Cómo se comprobó que es equivalente

1. **Contrato**: `api/test/contrato.test.ts` ejecuta los casos de las compuertas de aprobación y transición, el avance calculado y el catálogo de campos permitidos con las mismas entradas y salidas del prototipo (40 pruebas).
2. **Regresión e2e del prototipo**: las pruebas de navegador del prototipo (39) corren contra esta API (solo se ajustaron rutas y el modo de sesión) (`node tools/correr-e2e.mjs`). Se retiraron las que dependían de Supabase o ya fallaban en el prototipo (`ia1`, `notif1`, `sem1`, `standby1`, `t10`, `servidor-ficticio`, `backend-humo`).
3. **Semántica de PostgreSQL replicada a propósito**: `NULL IN / NOT IN`, concatenación que da `NULL`, `jsonb` sin nulos, redondeo «mitad hacia fuera de cero», fecha real de Chile en compuertas, aprobación y transición.

## Diferencias conocidas

- **Roles**: el grupo de Entra manda el rol. Cambiar el rol de alguien en la pantalla Usuarios se revierte a lo que indique su grupo en pocos minutos (la API reconcilia cada 5 min); el cambio duradero se hace en el grupo. Desactivar a alguien en Usuarios sí se respeta.
- **Orden por id**: se ordena con comparación simple; el prototipo usaba la intercalación de PostgreSQL. Solo cambia el orden entre ids con mayúsculas/minúsculas mezcladas.
- **Orden del directorio de personas**: usa `Intl.Collator('es')` en lugar de la intercalación de PostgreSQL.
- Se agregaron: validación de token Entra, `GET /api/v1/auditoria`, esquema `bi` y la verificación del Front Door.
- Se retiraron: registro de cuentas, recuperación y cambio de contraseña.
- **Versión 2 (sin lógica en el front)**: se retiró del navegador todo lo que el prototipo calculaba o validaba (datos de demostración, migración de formatos antiguos, importación de respaldo completo, reinicio de datos, bitácora del cliente). Las listas de dominio solo se modifican con comandos; la escritura genérica responde 403 para ellas. Comandos nuevos: `apih_defaults`, `apih_trabajo`, `apih_pres_evaluar/marcar/aplicar_reglas`, `apih_nota_guardar/estado/visto/eliminar`, `apih_fase_cascada`. Se retiraron los comandos sin consumidor `apih_compuertas`, `apih_compuertas_aprobar`, `apih_faltan_aprobar`, `apih_faltan_transicion`.
