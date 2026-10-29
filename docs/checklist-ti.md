# Checklist de cumplimiento · revisión de TI

Respuesta punto por punto a la revisión de **José Curihuinca V.** (Software Architect) y **Antonio Vital Díaz Herrera** (Applied AI Specialist), más las brechas contra la Política de Desarrollo de Software.
Estado al 29-10-2026, sobre la rama `feature/v2-sin-logica-front` (base `825ceb1`).

**Leyenda.** ✅ Cumple (probado automáticamente en este repositorio) · 🟡 Parcial (se explica qué falta) · ❌ No cumple todavía · ⏳ Construido, solo se puede comprobar en dev con los servicios reales de Azure/Entra · ➖ No aplica a esta arquitectura.

Resumen: de **35 ítems**, ✅ 14 (4 de ellos con validación pendiente en dev) · 🟡 13 · ❌ 6 · ➖ 2. Lo que sigue en ❌ depende de decisiones o acciones de TI (revisión de Arquitectura, QA, SharePoint, comprar vs construir, pentest, red privada/WAF en producción); ninguno es un defecto técnico del código.

Cómo se verifica todo lo marcado ✅: `npm run test:ci` (API: 59 pruebas, JUnit y cobertura), `npm run e2e` (SPA + API reales en navegador), `npm run lint:front` (guarda: sin lógica en la SPA), `npm run lint:terminos`, `npm run db:seco`, `tofu validate`. Todo corre en `azure-pipelines.yml` (y en GitHub Actions como espejo).

---

## A. Recomendaciones de José Curihuinca

| # | Recomendación | Estado | Qué se hizo / evidencia | Falta |
|---|---|---|---|---|
| J1 | Separación de responsabilidades (UI / reglas / datos) | 🟡 | La SPA ya no calcula ni decide: umbrales y parámetros por defecto (`apih_defaults`), señales y «mi trabajo» (`apih_trabajo`), importancia base de pasos y pendientes (`apih_cielo`), reglas de presentaciones (`apih_pres_evaluar`/`marcar`/`aplicar_reglas`), notas (`apih_nota_*`) y cascada de fases (`apih_fase_cascada`) viven en la API. Guarda `tools/lint-front.mjs` en CI falla si vuelve a aparecer lógica. | Quedan residuos de presentación en el navegador, listados en la sección D. |
| J2 | Eliminar lógica duplicada: aprobación de propuestas, completar hitos, solicitudes de cambio, reapertura | ✅ | Cada una existe una sola vez, como comando del servidor (`apih_aprobar_propuesta`, `apih_hito_estado`, `apih_solicitar_cambio`/`apih_resolver_cambio`, `apih_reabrir`, `apih_transicion`). La escritura genérica de las 11 listas de dominio responde **403**, así que no hay segunda vía para saltarse la regla. Pruebas: bloque «una sola vía de escritura» en `api/test/http.test.ts`; e2e `aprob-srv`, `cmd-srv`, `ciclo1`. | — |
| J2b | Eliminar comandos que la UI no usa | ✅ | Se retiraron `apih_compuertas`, `apih_compuertas_aprobar`, `apih_faltan_aprobar`, `apih_faltan_transicion` (sin consumidor; sus funciones siguen como apoyo interno de la transición y de los cálculos). Revisión automática: ningún comando registrado queda sin uso en la SPA, las herramientas o las pruebas. | — |
| J3 | Integridad transaccional | ✅ ⏳ | Una solicitud = una `UnitOfWork`; si algo falla se revierte todo (`mark`/`rollback`). En Azure SQL, transacción + `sp_getapplock` exclusivo entre instancias. Prueba: `api/test/nucleo.test.ts`. | El adaptador SQL no se ejecutó contra Azure SQL real (⏳ dev). |
| J4 | Autorización en el backend | ✅ | Rol (grupo de Entra), áreas, `ve_todo`, `ve_montos` se resuelven en la API en cada solicitud; los montos se ocultan al leer y se conservan al escribir sin permiso. 40 pruebas de contrato + e2e `permisos-srv`. | El *gating* de botones de la SPA es solo cosmético (el servidor decide igual). |
| J5 | Modularidad del frontend | 🟡 | Módulos ES por área (`web/js/00…10`), sin compilación; capas `ApiService`/`DataService` separadas de las vistas; `01-nucleo`, `02-datos` sin reglas. | Siguen siendo módulos grandes (vistas, gobierno, administración). Se puede dividir más sin cambiar comportamiento; no se hizo para no mezclar con este cambio. |
| J6 | Retiro de asistencia automatizada | ✅ | No hay clientes, claves ni llamadas a servicios de generación automática; único host externo: inicio de sesión de Microsoft. `tools/lint-terminos.mjs` (CI) falla si aparece un término vetado; e2e `sin-externos`. | — |
| J7 | Cumplimiento de la política | 🟡 | Ver sección C (Terraform ✅, pipeline ✅, resto pendiente). | Ver C. |
| J8 | Nueva revisión de Arquitectura antes de producción | ❌ | Se prepara el Documento de Arquitectura (`docs/arquitectura.md`, Anexo 1). | Hay que **agendar la revisión**; producción (27-11) queda condicionada a esa aprobación. |

## B. Hallazgos de Antonio Vital (17)

| # | Sev. | Hallazgo | Estado | Qué se hizo / evidencia | Falta |
|---|---|---|---|---|---|
| V1 | Alta | Autorización solo en el navegador | ✅ | Ver J4. El navegador no decide permisos; el servidor responde 403 por registro (`permiso: true`). | — |
| V2 | Alta | Sin validación de esquema | 🟡 | Catálogo de campos permitidos por lista (`campos_permitidos`), tipos y obligatorios validados en el servidor, importación con `?simular=true`, `p_*` de cada comando validados. **Los 8 comandos que reciben `p_datos` (iniciativa, hito, riesgo, decisión, compromiso, comité, documento, nota) rechazan con 400 y el nombre del campo cualquier clave fuera del catálogo** (`exigirCampos`, antes solo lo hacía la vía genérica y los comandos escribían en modo interno sin ese control). Pruebas: `api/test/campos.test.ts` (11) y e2e completo. | No hay esquema formal (JSON Schema/zod) por comando; los tipos y obligatorios siguen escritos a mano en cada uno. `APIH_Config` no tiene catálogo (configuración libre, ver D.1). |
| V3 | Alta | Aislamiento SERIALIZABLE | 🟡 ⏳ | No se usa SERIALIZABLE: las escrituras se serializan con un bloqueo de aplicación exclusivo (`sp_getapplock`) dentro de la transacción y una cola en proceso. Para este modelo (una sola vía de escritura) es equivalente en las escrituras. | Decisión de TI: aceptar el bloqueo de aplicación o exigir SERIALIZABLE. Validar en dev bajo concurrencia. |
| V4 | Alta | Build no reproducible | ✅ ⏳ | `package-lock.json` (raíz y API), `npm ci` en CI y Dockerfile, versiones fijas de Node, OpenTofu (con suma de comprobación), Playwright y CLI de Static Web Apps. La imagen de la API se construye **una vez** en la etapa Construir y se **promueve** (se carga, se verifica su id y se sube al ACR): el despliegue ya no ejecuta `docker build` ni `az acr build`. | Validar en dev el flujo de la imagen y de la plantilla (`pipelines/desplegar.yml`); no se pudo ejecutar en Azure DevOps ni construir la imagen en este entorno (sin Docker). |
| V5 | Alta | Reglas duplicadas (umbral crítico en dos fuentes) | 🟡 | Única fuente `CFG_DEF` en la API (`umbralCritico`, `tolDesv`, `diasSinUpdate`, `decMaxDias`, `decEscalaDias`, `propDiasAmb/Rojo`, `capacidadMax`, `cieloMeta`); la SPA los lee de `apih_defaults` (se retiró el último literal que quedaba en `07-gobierno.js`: `propDiasAmb`, `propDiasRojo`, `cieloMeta`). `lint-front` ahora también falla si un objeto del front trae uno de esos parámetros con un número. Los riesgos críticos que se muestran (`CALC.riesgos[id].critico`) los decide el servidor. | **La vista previa de «cargar archivo de proyecto» (`06-administracion.js`, importación de JSON) valida y decide en el navegador**: tipos, rangos, listas de valores, pertenencia de hitos/riesgos y la regla «riesgo crítico sin mitigación se omite» (`prob × imp ≥ umbral`), que existe también en la API (`ciclo.ts`). Para cerrarlo hay que mover esa vista previa a un comando del servidor con modo simulación (`apih_importar_proyecto`, `?simular=true`) y que la SPA solo muestre el resultado. Las vistas `bi` entregan `exposicion` pero no el umbral: Power BI tendría que leerlo de la configuración. |
| V6 | Media | Pipeline sin variables, artefacto, despliegue infra + SQL | ✅ ⏳ | `azure-pipelines.yml` + `pipelines/desplegar.yml`: Construir → artefactos únicos (`apih`, `apih-imagen`) → Dev y Producción con la misma plantilla (plan publicado → aprobación → apply de ese plan → migraciones → imagen promovida → SPA/Teams → sondas). Las variables vienen del grupo del ambiente (`AZURE_SUBSCRIPTION_ID`, `TENANT_ID`, `SQL_ADMIN_*`, `SQL_GRUPO_BI`, `TEAMS_APP_ID`, estado remoto); ya no se usan los `.tfvars.example` en el despliegue. La etapa de Producción dejó de ser un `echo`. | No se pudo ejecutar en Azure DevOps. Crear `service connection`, grupos de variables y ambientes con aprobadores; no aprobar producción antes de la revisión de Arquitectura, el pentest y QA. |
| V7 | Media | Base pública / clave Storage / plan en retiro | ✅ ⏳ | Sin cadenas de conexión ni claves: identidad administrada y solo Entra en SQL. En producción `red_privada = true` (sin acceso público). El plan de App Service no se usa (Container Apps + Static Web App). | Validar `plan`/`apply` en dev. |
| V8 | Media | La API confía en el principal del encabezado | ✅ | Se valida la firma del token (JWKS, `aud`, `iss`, `tid`); el acceso `dev:` está prohibido en producción; con Front Door configurado, el acceso directo sin `X-Azure-FDID` recibe 403 aunque traiga token válido (nueva prueba «acceso directo»). | Confirmar en dev que el Container App solo es alcanzable por Front Door. |
| V9 | Media | Reintentos SQL de 60 s dentro de la petición | 🟡 | No hay bucle de reintentos; la espera máxima por el bloqueo es 30 s (`LockTimeout`) y devuelve error. | Reducir y medir en dev; un reintento corto con *backoff* si TI lo pide. |
| V10 | Media | Notificaciones (envía antes de registrar, token por mensaje) | ➖ | La API no envía correo ni mensajes: los avisos se **calculan** al leer (`CALC.notif`) y no hay envío. No existe el patrón enviar-antes-de-registrar. | Si se agrega envío real, hacerlo con bandeja de salida transaccional. |
| V11 | Media | SPA monolítica, CSP `unsafe-inline`, base64, correos admin | 🟡 | CSP: `script-src 'self'`, `style-src 'self'`, sin `unsafe-eval`; sin dependencias externas salvo Microsoft; correos de administración ya no están en código (perfiles en base). | Queda `style-src-attr 'unsafe-inline'` (atributos `style=""`), imágenes `data:` y `auth-*.html` con `style-src 'unsafe-inline'`. |
| V12 | Media | Generador de código del servidor | ➖ | No hay generación de código en el servidor; los comandos son TypeScript escrito y probado. | — |
| V13 | Baja | Logging sin id de correlación | ✅ | `X-Request-Id` (se acepta el entrante si es válido, si no se genera), presente en cada línea de log, en la respuesta y en el cuerpo de todo error (`id`). Prueba en `http.test.ts`. | — |
| V14 | Baja | Id mal codificado → 500 | ✅ | Errores de entrada de Fastify y rutas con ids mal codificados responden 4xx (`code: entrada`), nunca 500. Prueba en `http.test.ts`. | — |
| V15 | Baja | `require` en try/catch | ✅ | Todo es ESM con `import` estático (API y SPA); no hay `require` condicional. | — |
| V16 | Baja | Pruebas sin cobertura ni JUnit; e2e fuera de CI | 🟡 | `npm run test:ci`: JUnit (`test-results/api-junit.xml`) y cobertura Cobertura/lcov; e2e en el pipeline con JUnit. | Cobertura actual **47 % de líneas**; no hay umbral mínimo ni pruebas del adaptador SQL. |
| V17 | Baja | READMEs contradictorios, un commit gigante, falta `.gitattributes` | 🟡 | README único y alineado con la documentación; `.gitattributes` agregado. | El historial real de commits pequeños no se puede reescribir; desde ahora, un cambio por PR (ver C). |

## C. Política de Desarrollo de Software

| # | Brecha (sección) | Estado | Detalle | Falta |
|---|---|---|---|---|
| P1 | Terraform (§4.3, §11.1) | ✅ ⏳ | `infra/terraform` con `fmt`/`validate` en CI; estado remoto en el pipeline. | `plan`/`apply` en dev; convención de nombres y estado remoto de TI. |
| P2 | Documento de Arquitectura, Anexo 1 (§11.1, §11.2) | ❌ | Documento listo en `docs/arquitectura.md`. | Agendar la revisión de Arquitectura. |
| P3 | Ambiente QA separado (§4.3) | ❌ | El pipeline está preparado por ambiente. | TI debe crear QA (suscripción/grupo de recursos) o indicar que dev cumple ese rol. |
| P4 | SharePoint + readme (§2, §27) | ❌ | `README.md` apunta a la documentación. | Carpeta en SharePoint y enlace oficial. |
| P5 | Continuidad Operacional y Plan de Soporte (§16, §27) | 🟡 | `docs/continuidad-operacional.md` y `docs/plan-soporte.md` (borradores completos). | Revisión y firma de TI, datos de contacto y horarios. |
| P6 | GitFlow y commits (§6, §7) | 🟡 | Ramas `feature/*`, PR por cambio, pipeline con `main`/`develop`/`release/*`. | Creación de `develop` y convención de commits en el repo `ar-az-apih`. |
| P7 | NIST 800-171 / ISO 27034 (§12, §26.5) | 🟡 | Controles cubiertos: autenticación, mínimo privilegio, auditoría, cifrado en tránsito, sin secretos. | Mapa formal de controles; lo prepara Seguridad. |
| P8 | Comprar vs construir (§15) | ❌ | — | Decisión de negocio/TI; no es técnica. |
| P9 | Pentest y red privada/WAF en producción (§13) | ❌ | Variables `red_privada`/`waf` listas. | Coordinar el pentest antes del 27-11. |

## D. Residuos honestos (lo que aún no es «cero lógica en el front»)

1. **Ajustes, eventos, presentaciones y plantillas** siguen guardándose por la escritura genérica de `APIH_Config` (son configuración sin reglas de negocio). Las listas de dominio ya no.
2. **Gating de la interfaz** (`puedeGobernar`, `esMia`): solo oculta botones; el servidor autoriza igual.
3. **Ajuste personal de importancia**: la suma y el límite 0–100 se hacen en el navegador para mostrar el valor al instante (el servidor entrega la base).
4. **Filtro de área de pantalla** y **exportación a Excel**: se arman en el navegador con datos ya autorizados por la API.
5. `fieldsOf` conserva el cálculo de columnas heredadas para la sincronización de ajustes.
6. **Vista previa de «cargar archivo de proyecto»** (importación de JSON en `06-administracion.js`): valida tipos, rangos, listas de valores y pertenencia, y aplica la regla «riesgo crítico sin mitigación se omite» en el navegador; el servidor valida de nuevo al guardar cada elemento (campos, rangos, permisos), pero no la regla del umbral. Pendiente: comando `apih_importar_proyecto` con simulación.

## E. Lo que no se pudo comprobar desde este repositorio

Inicio de sesión real con Entra ID y Teams · Azure SQL real (adaptador y migraciones) · `tofu plan`/`apply` · Azure DevOps (pipeline) · Power BI · concurrencia real · pentest.
