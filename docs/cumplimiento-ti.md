# Cumplimiento de los requisitos de TI

Estado al 29-10-2026. El detalle punto por punto de la revisión de José Curihuinca y Antonio Vital, y de la política, está en [`checklist-ti.md`](checklist-ti.md). **Verificado** = probado automáticamente en este repositorio (CI). **Por validar en dev** = está construido, pero solo se
puede comprobar contra los servicios reales de Azure/Entra de Aramark (no se pudo desde el entorno de desarrollo del repositorio).

| # | Requisito de TI | Cómo se cumple | Evidencia | Estado |
|---|---|---|---|---|
| 1 | Tres capas: SPA, API y base de datos | `web/` (SPA estática), `api/` (Fastify, contenedor), `db/azure-sql/` (Azure SQL). La SPA no habla con la base: solo con `/api/v1`. | `docs/arquitectura.md` | Verificado |
| 2 | SPA con Entra ID, publicable en Teams | MSAL (redirección) en navegador; dentro de Teams usa la ventana de autenticación de Teams (`auth-start.html` / `auth-end.html`). Paquete de la app con `tools/teams-paquete.mjs`. CSP sin `unsafe-inline`; `frame-ancestors` solo Teams/Office (`staticwebapp.config.json`). | e2e `sin-externos`; flujo de sesión probado con el acceso de desarrollo | Por validar en dev (inicio de sesión real y pestaña de Teams) |
| 3 | Autorización por rol, área y monto, en la API | Cada solicitud se resuelve en el servidor: rol (admin/editor/lector), áreas del perfil, `ve_todo`, `ve_montos` (los montos se ocultan por clave al leer y, al escribir, se conservan los valores previos si la persona no tiene permiso). La SPA solo refleja lo que el servidor devuelve. | Pruebas de contrato (compuertas, avance, catálogo de campos), `permisos-srv`, `usuarios-srv`, `campo-srv`, `api/test/*` | Verificado |
| 4 | Azure SQL como base de datos | `AzureSqlBackend` (identidad administrada, sin contraseña), escrituras serializadas con `sp_getapplock`, transacción por solicitud. Esquema en migraciones T-SQL. | Misma lógica de dominio probada con el almacén en memoria; el adaptador SQL no se pudo ejecutar contra Azure SQL aquí | Por validar en dev |
| 5 | Infraestructura como código (Terraform) | `infra/terraform/`: grupo de recursos, Log Analytics, ACR, identidad, Azure SQL (solo Entra, auditoría), Container App, Static Web App, y en producción red privada + Front Door con WAF. Registros de aplicación y grupos de Entra incluidos. | `tofu fmt` y `tofu validate` en CI | Verificados formato y validación; `plan`/`apply` por hacer en dev |
| 6 | Sin integraciones de generación automática de contenido ni su terminología | No hay clientes, claves ni llamadas a servicios de generación automática. El único host externo permitido es el inicio de sesión de Microsoft. Una regla de CI falla si aparece cualquier término vetado en código, documentación o infraestructura. | `tools/lint-terminos.mjs` (CI), e2e `sin-externos` | Verificado |
| 7 | Exportar/importar JSON, validando en el servidor | La SPA conserva exportar. La importación de iniciativas pasa por el comando `apih_importar_iniciativas`: el servidor depura el archivo (campos permitidos, tipos, fechas, referencias), omite lo repetido y devuelve avisos. La escritura genérica de listas de dominio responde 403. | e2e `imp1`, `imp2`, `imp3`, `cam1`, `xss1`; `api/test/http.test.ts` | Verificado |
| 8 | Auditoría e historial | Tabla `apih.auditoria` de solo-agregar (la identidad de la API no puede actualizar ni borrar, salvo completar `campos` del último cambio). Bitácora funcional por iniciativa y `GET /api/v1/auditoria` (solo Administra). | `api/test/nucleo.test.ts`, e2e `his1`; permisos en `V004__permisos.sql` | Verificado la lógica; permisos SQL por validar en dev |
| 9 | Roles por grupos de Entra, sin contraseñas | El rol sale de los grupos del token (`ApplicationGroup`: admin > editor > lector). Sin grupo, la API responde 403. No existe registro, recuperación ni cambio de contraseña. El perfil se crea en el primer ingreso; las áreas y los permisos de monto los administra Administra en la propia aplicación. | `api/test/http.test.ts` (grupos, 403 sin grupo, exceso de grupos rechazado) | Verificado con tokens de prueba; por validar con Entra |
| 10 | Vistas para Power BI | Esquema `bi` con vistas de iniciativas, hitos, riesgos, decisiones, cambios y auditoría. Los montos se muestran solo a quien tenga el grupo BI. | `V003__vistas_powerbi.sql`, `V004__permisos.sql` | Por validar en dev (conexión de Power BI) |
| 11 | Solo migraciones / IaC (nada manual) | `tools/migrar.mjs` aplica `V###__*.sql` en orden, guarda su huella (SHA-256) y se niega a ejecutar una migración ya aplicada si fue editada. La identidad de la API no puede alterar el esquema (`DENY ALTER`). Infraestructura solo por Terraform. | `node tools/migrar.mjs --seco` en CI | Verificado el ejecutor; aplicación por hacer en dev |
| 12 | Fechas: dev 04-11, prod 27-11 | Ver `docs/despliegue.md` (plan y lista de verificación por fecha). | — | En plan |
| 13 | Producción: red privada, WAF, pentest | `red_privada = true` (punto de conexión privado a SQL, sin acceso público) y `waf = true` (Front Door Premium + WAF; la API rechaza lo que no traiga el identificador del Front Door, pero su origen sigue siendo público: ver `docs/despliegue.md` §Riesgo abierto). El pentest lo coordina TI antes del 27-11 (alcance en `docs/despliegue.md`). | Variables en `envs/prod.tfvars.example` | Pendiente (producción) |

## Fidelidad funcional con el prototipo

La versión corporativa es funcionalmente idéntica al prototipo (`apih-prototipo-arquitectura`): las funciones `apih_*` de PostgreSQL se
portaron a TypeScript con los mismos nombres y argumentos (cantidad en el bloque de cifras de `checklist-ti.md`), y la SPA es la misma salvo el acceso y la capa de datos.
Evidencia: las pruebas de contrato con los casos del prototipo y la regresión e2e completa del prototipo corriendo contra esta API
(`node tools/correr-e2e.mjs`). Detalle y diferencias conocidas en `docs/portabilidad.md`.

## Lo que no se pudo comprobar desde este repositorio

1. Inicio de sesión real con Entra ID y la pestaña dentro de Teams.
2. Ejecución del adaptador y de las migraciones contra Azure SQL (la CI ya las prueba contra SQL Server 2022 en contenedor, sin V004, que usa Entra ID).
3. `tofu plan` / `apply` contra la suscripción de Aramark.
4. Conexión de Power BI a las vistas.

Los cuatro puntos son la primera tarea del despliegue en dev (04-11) y están en la lista de verificación de `docs/despliegue.md`.
