# Documento de Arquitectura · APIH Corporativo (Anexo 1)

Versión 2 · 29-10-2026 · Responsable: Christian Tolosa (IT Business Partner). Para revisión de Arquitectura/ARB antes de producción (27-11).

```mermaid
flowchart LR
  P[Persona] -->|Teams o navegador| SPA[SPA estática<br/>Static Web App]
  SPA -->|MSAL / ventana de Teams| ENTRA[Microsoft Entra ID]
  SPA -->|HTTPS + token| WAF[Front Door + WAF<br/>solo producción]
  WAF --> API[API de APIH<br/>Container App]
  SPA -.dev.-> API
  API -->|valida el token (JWKS)| ENTRA
  API -->|identidad administrada| SQL[(Azure SQL<br/>esquemas apih y bi)]
  BI[Power BI] -->|grupo BI, solo lectura| SQL
```

## Capas

**SPA (`web/`)**. Módulos ES sin compilación, CSP estricta (`script-src 'self'`, sin estilos incrustados). Reglas de negocio: ninguna;
la SPA pide permisos, cálculos y comandos al servidor y solo los presenta. Acceso: `Sesion` (MSAL o ventana de Teams) y `PantallaAcceso`;
datos: `ApiService` (mismos nombres de método que usaba la interfaz).

**API (`api/`)**. Fastify + TypeScript. Una solicitud = una unidad de trabajo (`UnitOfWork`) sobre un puerto `Backend`:
`AzureSqlBackend` en producción y `MemoriaBackend` en pruebas y modo local. Las escrituras se serializan (cola en proceso +
`sp_getapplock` dentro de la transacción) y se confirman al final; si algo falla no se guarda nada. Los errores devuelven
`{ message, hint, code }` (`hint` = campo con el problema).

**Datos (`db/azure-sql/`)**. `apih.registros(lista, id, datos, actualizado, modificado_por, area, propietario)` guarda cada objeto de
dominio como JSON versionado; `perfiles`, `auditoria`, `claves_monto` y `campos_permitidos` completan el modelo. Las vistas `bi.*`
exponen columnas planas para Power BI.

## Una sola vía de escritura y una sola fuente de reglas

- Las listas de dominio (proyectos, propuestas, hitos, riesgos, decisiones, cambios, compromisos, comités, documentos, bitácora, notas) **solo se modifican con comandos** (`POST /comandos/:nombre`). La escritura genérica (`/registros/lote`, `/registros/borrar`) responde **403** para esas listas y queda para configuración y ajustes (`APIH_Config`).
- Cada comando valida, aplica la regla, escribe y deja la bitácora dentro de la misma transacción. No hay segunda implementación en el navegador.
- Los parámetros por defecto (umbral crítico, tolerancias, días sin actualización, capacidad, meta del cielo, etc.) tienen una sola fuente (`CFG_DEF`, expuesta por `apih_defaults`). La SPA no tiene literales de respaldo.
- Lo que antes calculaba la SPA ahora lo entrega el servidor: avisos y matriz de notificaciones, señales y «mi trabajo» (`apih_trabajo`), pasos y pendientes del cielo (`apih_cielo`), reglas de presentaciones (`apih_pres_*`), notas (`apih_nota_*`), cascada de fases (`apih_fase_cascada`).
- La guarda `tools/lint-front.mjs` (CI) impide volver a mutar colecciones de dominio en el navegador, escribir por la vía genérica o fijar umbrales por defecto.
- Cada petición lleva un **id de correlación** (`X-Request-Id`), presente en los logs, en la respuesta y en el cuerpo de cualquier error (`id`).

## Rutas

| Método y ruta | Uso |
|---|---|
| `GET /salud`, `GET /listo` | Sondas (sin token). `/listo` consulta la base. |
| `GET /api/v1/registros?lista=` | Lectura paginada con visibilidad por área y montos ocultos según permiso. |
| `GET /api/v1/stamp` | Última modificación visible (la SPA sondea cambios con esto). |
| `POST /api/v1/registros/lote[?simular=true]` | Solo configuración y ajustes (las listas de dominio responden 403). Control de versión; resultado por registro. |
| `POST /api/v1/registros/borrar` | Eliminación en configuración, con permisos por registro (dominio: 403). |
| `POST /api/v1/comandos/:nombre` | Comandos de dominio (`apih_aprobar_propuesta`, `apih_transicion`, `apih_calculos`, …). |
| `GET /api/v1/auditoria` | Auditoría (solo Administra). |
| `GET /api/v1/openapi.json` | Contrato generado desde el código (`docs/openapi.json`). |

## Seguridad

- Token de Entra validado con la clave pública del tenant (firma, `aud`, `iss`, `tid`). Rol desde grupos (`ApplicationGroup`); si el token trae exceso de grupos se rechaza en lugar de dar acceso por omisión.
- El acceso de desarrollo (`Bearer dev:correo:grupo`) está prohibido en producción (la API no arranca así) y la API en producción no admite el almacén en memoria.
- En producción la API solo atiende tráfico con la cabecera `X-Azure-FDID` del Front Door configurado (excepto `/salud` y `/listo`).
- Cabeceras: `Cache-Control: no-store`, `X-Content-Type-Options`, `Referrer-Policy`, HSTS. CORS limitado a los orígenes configurados.
- SQL: identidad administrada, sin contraseñas ni cadenas de conexión con secretos; la identidad de la API no puede alterar el esquema ni modificar la auditoría.
- Los montos (`presupuesto`, `gastado`, `beneficio`, `ahorroReal`, `monto`, `costo`, `pNue`, `pAnt`) se ocultan al leer y, si la persona no tiene `ve_montos`, al guardar se conservan los valores que ya tenía el registro.

## Roles

| Grupo de Entra | Rol | Puede |
|---|---|---|
| `APIH-<entorno>-Administra` | admin | Todo, incluida la administración de usuarios, áreas, importación y auditoría. |
| `APIH-<entorno>-Edita` | editor | Editar lo de sus áreas (y proyectos asignados). |
| `APIH-<entorno>-Lee` | lector | Ver lo de sus áreas, sin editar. |

Un grupo decide el **rol**; las **áreas**, el acceso a montos y el cargo los administra Administra dentro de APIH (pantalla Usuarios).
Quitar a alguien del grupo le corta el acceso en la siguiente renovación del token; para cortarlo de inmediato, Administra lo desactiva en Usuarios.
