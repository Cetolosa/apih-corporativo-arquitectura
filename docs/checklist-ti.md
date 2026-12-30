# Checklist de cumplimiento · revisión de TI

Respuesta punto por punto a la revisión de **José Curihuinca V.** (Software Architect) y **Antonio Vital Díaz Herrera** (Applied AI Specialist), más las brechas contra la Política de Desarrollo de Software.
Estado al 30-12-2026. **Nada se ha ejecutado en Azure, Entra ni Azure DevOps.**

**Leyenda.** ✅ Cumple (cubierto por pruebas automáticas de este repositorio) · ⏳ Construido, **no ejecutado** contra los servicios reales: no se da por cumplido · 🟡 Parcial (se explica qué falta) · ❌ No cumple todavía · ➖ No aplica a esta arquitectura.

<!-- resumen:inicio -->
Resumen: de **28 ítems**, ✅ 14 · ⏳ 7 · 🟡 3 · ❌ 2 · ➖ 2.
<!-- resumen:fin -->

<!-- cifras:inicio -->
| Cifra | Valor | Origen |
|---|---|---|
| Comandos `apih_*` de la API | 89 | `api/src/http/esquemas.ts` |
| Migraciones | 35 (V001–V035) | `db/azure-sql/migraciones` |
| Pruebas de la API | 309 aprobadas, 0 con falla, 32 omitidas (requieren SQL Server). De ellas, 40 son de contrato. | `test-results/api-junit.xml` |
| Cobertura de la API | 68,2 % de líneas y 73,0 % de ramas | `test-results/cobertura` |
| Pruebas e2e definidas | 68 (cifra de la lista, no de una ejecución) | `tools/correr-e2e.mjs` |

Generado con `node tools/cifras-docs.mjs` sobre el commit `73109d5`. Volver a generar tras cualquier cambio de código.
<!-- cifras:fin -->

Verificaciones: `npm run test:ci`, `node tools/correr-e2e.mjs`, `node tools/lint-front.mjs`, `node tools/lint-terminos.mjs`, `node tools/migrar.mjs --seco`, `tofu fmt`/`validate`. Están definidas en `azure-pipelines.yml` (nunca ejecutado) y en GitHub Actions; el resultado vigente es el de la última corrida de cada una.

---

## A. Recomendaciones de José Curihuinca

| # | Recomendación | Estado | Qué se hizo / evidencia | Falta |
|---|---|---|---|---|
| J1 | Separación de responsabilidades (UI / reglas / datos) | ✅ | La SPA ya no calcula ni decide: umbrales y parámetros por defecto (`apih_defaults`), señales y «mi trabajo» (`apih_trabajo`), importancia de pasos y pendientes con su ajuste personal y puntaje 0–100 (`apih_cielo`: `base`, `aj`, `pts`; `apih_ajustar_paso`, `apih_guardar_tarea`, `apih_tarea_estado`), reglas de presentaciones (`apih_pres_evaluar`/`marcar`/`aplicar_reglas`), notas (`apih_nota_*`), cascada de fases (`apih_fase_cascada`) y carga de archivo de proyecto (`apih_importar_proyecto`) viven en la API. Los ajustes y preferencias tienen una sola vía de escritura (`apih_guardar_ajuste`: clave permitida, permiso, rangos de umbrales, tamaño); la escritura genérica de `APIH_Config` responde 403. Guarda `tools/lint-front.mjs` en CI falla si vuelve a aparecer lógica. | Lo que queda en el navegador es presentación (sección D). |
| J2 | Eliminar lógica duplicada: aprobación de propuestas, completar hitos, solicitudes de cambio, reapertura | ✅ | Cada una existe una sola vez, como comando del servidor (`apih_aprobar_propuesta`, `apih_hito_estado`, `apih_solicitar_cambio`/`apih_resolver_cambio`, `apih_reabrir`, `apih_transicion`). La escritura genérica de las 11 listas de dominio responde **403**, así que no hay segunda vía para saltarse la regla. Pruebas: bloque «una sola vía de escritura» en `api/test/http.test.ts`; e2e `aprob-srv`, `cmd-srv`, `ciclo1`. | — |
| J2b | Eliminar comandos que la UI no usa | ✅ | Se retiraron `apih_compuertas`, `apih_compuertas_aprobar`, `apih_faltan_aprobar`, `apih_faltan_transicion` (sin consumidor; sus funciones siguen como apoyo interno de la transición y de los cálculos). Revisión automática: ningún comando registrado queda sin uso en la SPA, las herramientas o las pruebas. | — |
| J3 | Integridad transaccional | ⏳ | Una solicitud = una `UnitOfWork`; si algo falla se revierte todo (`mark`/`rollback`). En Azure SQL, transacción + `sp_getapplock` exclusivo entre instancias. Prueba: `api/test/nucleo.test.ts`. | El adaptador SQL no se ejecutó contra Azure SQL real (⏳ dev). |
| J4 | Autorización en el backend | ✅ | Rol (grupo de Entra), áreas, `ve_todo`, `ve_montos` se resuelven en la API en cada solicitud; los montos se ocultan al leer y se conservan al escribir sin permiso. Pruebas de contrato + e2e `permisos-srv`. | El *gating* de botones de la SPA es solo cosmético (el servidor decide igual). |
| J5 | Modularidad del frontend | ✅ | Módulos ES por área (`web/js/00…11`), sin compilación; ningún archivo pasa de ~520 líneas (las vistas, gobierno, administración, presentaciones, extensiones, interfaz y el generador se partieron en archivos con sufijo `b`, `c`, `a` o `2`, sin cambiar comportamiento). Capas `ApiService`/`DataService` separadas de las vistas; `01-nucleo`, `02-datos` sin reglas. Orden de carga y dependencias verificados en el Prototipo (`tools/verificar-modulos.js`); el front es idéntico en ambos repos (paridad). | Una función única puede seguir siendo larga dentro de su archivo. |
| J6 | Retiro de asistencia automatizada | ✅ | No hay clientes, claves ni llamadas a servicios de generación automática; único host externo: inicio de sesión de Microsoft. `tools/lint-terminos.mjs` (CI) falla si aparece un término vetado; e2e `sin-externos`. | — |

## B. Hallazgos de Antonio Vital (17)

| # | Sev. | Hallazgo | Estado | Qué se hizo / evidencia | Falta |
|---|---|---|---|---|---|
| V1 | Alta | Autorización solo en el navegador | ✅ | Ver J4. El navegador no decide permisos; el servidor responde 403 por registro (`permiso: true`). | — |
| V2 | Alta | Sin validación de esquema | ✅ | Catálogo de campos permitidos por lista (`campos_permitidos`), tipos y obligatorios validados en el servidor, importación con `?simular=true`, `p_*` de cada comando validados. **Los 8 comandos que reciben `p_datos` (iniciativa, hito, riesgo, decisión, compromiso, comité, documento, nota) rechazan con 400 y el nombre del campo cualquier clave fuera del catálogo** (`exigirCampos`, antes solo lo hacía la vía genérica y los comandos escribían en modo interno sin ese control). Pruebas: `api/test/campos.test.ts` (11) y e2e completo. **Esquema formal por comando (29-10):** `api/src/http/esquemas.ts` define en JSON Schema el tipo de cada argumento `p_*` y los argumentos permitidos y obligatorios de todos los comandos; la API rechaza con 400 (y el nombre del argumento) antes de ejecutar, y OpenAPI publica el mismo esquema (`docs/openapi.json`). Pruebas: `api/test/esquemas.test.ts`. | —. `APIH_Config` sigue sin catálogo (configuración libre, ver D.1). |
| V3 | Alta | Aislamiento SERIALIZABLE | ⏳ | Las transacciones de escritura se abren con **SERIALIZABLE** (`azuresql.ts`) y, además, se serializan con un bloqueo de aplicación exclusivo (`sp_getapplock`) dentro de la misma transacción, que evita esperas por interbloqueo entre escritores. Pruebas con doble de `mssql` (nivel de aislamiento, bloqueo, rollback, 503, serialización, orden de cambios, mapeo de filas) y prueba de integración con **dos réplicas de la API escribiendo a la vez contra un SQL Server real** (`api/test/azuresql.integ.test.ts`, job `sql` del CI). | **Sin ejecutar contra Azure SQL.** Las pruebas de integración corren contra SQL Server en contenedor (job `sql` de GitHub CI y de Azure DevOps, este último nunca ejecutado); en la generación de estas cifras quedaron omitidas. Falta medir rendimiento en Azure SQL. Un escritor a la vez (bloqueo global). |
| V4 | Alta | Build no reproducible | ⏳ | `package-lock.json` (raíz y API), `npm ci` en CI y Dockerfile, imagen base fijada por digest, lock de proveedores de OpenTofu, versiones fijas de Node, OpenTofu (con suma de comprobación), Playwright y CLI de Static Web Apps. La imagen de la API se construye **una vez** en la etapa Construir y se **promueve** (se carga, se verifica su id y se sube al ACR): el despliegue ya no ejecuta `docker build` ni `az acr build`. | Validar en dev el flujo de la imagen y de la plantilla (`pipelines/desplegar.yml`); no se pudo ejecutar en Azure DevOps ni construir la imagen en este entorno (sin Docker). |
| V5 | Alta | Reglas duplicadas (umbral crítico en dos fuentes) | ✅ | Única fuente `CFG_DEF` en la API (`umbralCritico`, `tolDesv`, `diasSinUpdate`, `decMaxDias`, `decEscalaDias`, `propDiasAmb/Rojo`, `capacidadMax`, `cieloMeta`); la SPA los lee de `apih_defaults` (se retiró el último literal que quedaba en `07-gobierno.js`: `propDiasAmb`, `propDiasRojo`, `cieloMeta`). `lint-front` ahora también falla si un objeto del front trae uno de esos parámetros con un número. Los riesgos críticos que se muestran (`CALC.riesgos[id].critico`) los decide el servidor. | La vista previa de «Completar con archivo» la arma el servidor: `apih_importar_proyecto` con `p_simular=true` aplica el archivo con las reglas de los formularios (`guardarIniciativa`, `guardarSubfase`, `guardarHito`, `guardarRiesgo`, incluido «riesgo crítico sin mitigación») dentro de la transacción y la deshace; con `p_simular=false` aplica lo mismo. La SPA solo envía el archivo y muestra cambios y omitidos. Las categorías de hito se validan en el servidor (`catsHito`, una sola lista). Pruebas: `api/test/archivo.test.ts` y e2e `imp3`/`xss1`. Las vistas `bi` entregan `exposicion` pero no el umbral: Power BI tendría que leerlo de la configuración. |
| V6 | Media | Pipeline sin variables, artefacto, despliegue infra + SQL | ⏳ | `azure-pipelines.yml` + `pipelines/desplegar.yml`: Construir → artefactos únicos (`apih`, `apih-imagen`) → Dev y Producción con la misma plantilla (etapa de plan → aprobación → apply de ese plan → aprobación → migraciones → imagen promovida → SPA/Teams → sondas). Las variables vienen del grupo del ambiente (`AZURE_SUBSCRIPTION_ID`, `TENANT_ID`, `SQL_ADMIN_*`, `SQL_GRUPO_BI`, `TEAMS_APP_ID`, estado remoto); ya no se usan los `.tfvars.example` en el despliegue. La etapa de Producción dejó de ser un `echo`. | No se pudo ejecutar en Azure DevOps. Crear `service connection`, grupos de variables y ambientes con aprobadores; no aprobar producción antes del pentest. |
| V7 | Media | Base pública / clave Storage / plan en retiro | ⏳ | Sin cadenas de conexión ni claves: identidad administrada y solo Entra en SQL. En producción `red_privada = true` (sin acceso público). El plan de App Service no se usa (Container Apps + Static Web App). | Validar `plan`/`apply` en dev. |
| V8 | Media | La API confía en el principal del encabezado | 🟡 | Se valida la firma del token (JWKS, `aud`, `iss`, `tid`); el acceso `dev:` está prohibido en producción; con Front Door configurado, el acceso directo sin `X-Azure-FDID` recibe 403 aunque traiga token válido (nueva prueba «acceso directo»). | **El origen de la API es público** y solo se compara `X-Azure-FDID`: ver `docs/despliegue.md` §Riesgo abierto. TI decide si se cierra. |
| V9 | Media | Reintentos SQL de 60 s dentro de la petición | ⏳ | Sin esperas largas: tiempo máximo por sentencia y de conexión **15 s** (antes 60/30 s), espera del bloqueo **5 s** (antes 30 s). Ante un error **transitorio** de Azure SQL (1205, 40613, 40501, 40197, 49918…, cortes de red) o bloqueo no obtenido, la transacción completa se revierte y se reintenta **a lo más 2 veces** con 250 ms y 750 ms; los errores de negocio no se reintentan. Configurable (`reintentos`, `esperasMs`, `esperaBloqueoMs`). Pruebas en `api/test/azuresql.test.ts`. | Medir en dev los tiempos reales y ajustar si TI lo pide. |
| V10 | Media | Notificaciones (envía antes de registrar, token por mensaje) | ➖ | La API no envía correo ni mensajes: los avisos se **calculan** al leer (`CALC.notif`) y no hay envío. No existe el patrón enviar-antes-de-registrar. | Si se agrega envío real, hacerlo con bandeja de salida transaccional. |
| V11 | Media | SPA monolítica, CSP `unsafe-inline`, base64, correos admin | ✅ | CSP: `script-src 'self'`, `style-src 'self'`, sin `unsafe-eval`; sin dependencias externas salvo Microsoft; correos de administración ya no están en código (perfiles en base). **CSP sin `unsafe-inline` (29-10):** `style-src-attr 'none'`, `img-src 'self' blob: data:` y `font-src 'self'`. `data:` queda solo en `img-src` para exportar el reporte a PNG/PDF (el SVG generado se dibuja en un canvas; con `blob:` el navegador lo bloquea); una imagen no ejecuta código. El HTML generado no lleva `style=""`: el filtro central de `01-nucleo.js` los convierte en estilos aplicados por CSSOM, que la CSP no bloquea. `auth-*.html` con `style-src 'self'` y hoja `css/auth.css`. e2e `sin-externos` recorre todas las pantallas sin violaciones de CSP y `exportar1` descarga el PNG y el PDF. | — |
| V12 | Media | Generador de código del servidor | ➖ | No hay generación de código en el servidor; los comandos son TypeScript escrito y probado. | — |
| V13 | Baja | Logging sin id de correlación | ✅ | `X-Request-Id` (se acepta el entrante si es válido, si no se genera), presente en cada línea de log, en la respuesta y en el cuerpo de todo error (`id`). Prueba en `http.test.ts`. | — |
| V14 | Baja | Id mal codificado → 500 | ✅ | Errores de entrada de Fastify y rutas con ids mal codificados responden 4xx (`code: entrada`), nunca 500. Prueba en `http.test.ts`. | — |
| V15 | Baja | `require` en try/catch | ✅ | Todo es ESM con `import` estático (API y SPA); no hay `require` condicional. | — |
| V16 | Baja | Pruebas sin cobertura ni JUnit; e2e fuera de CI | ✅ | `npm run test:ci`: JUnit (`test-results/api-junit.xml`) y cobertura Cobertura/lcov; e2e en el pipeline con JUnit. Cobertura en el bloque de cifras, visible como aviso en GitHub CI, con **umbral mínimo** (62 % líneas, 60 % ramas) que hace fallar el CI si baja. Nueva prueba `api/test/robustez.test.ts`: cada comando registrado, con datos vacíos, inválidos o sin permiso, nunca responde 500; y un recorrido de proyecto por los comandos de negocio. | Subir el umbral a medida que se agreguen pruebas de comandos. |
| V17 | Baja | READMEs contradictorios, un commit gigante, falta `.gitattributes` | 🟡 | README único y alineado con la documentación; `.gitattributes` agregado. | El historial real de commits pequeños no se puede reescribir; desde ahora, un cambio por PR (ver C). |

## C. Política de Desarrollo de Software

| # | Brecha (sección) | Estado | Detalle | Falta |
|---|---|---|---|---|
| P1 | Terraform (§4.3, §11.1) | ⏳ | `infra/terraform` con `fmt`/`validate` en CI y lock de proveedores; estado remoto en el pipeline. | `plan`/`apply` en dev; convención de nombres y estado remoto de TI. |
| P4 | SharePoint + readme (§2, §27) | ❌ | `README.md` apunta a la documentación. | Carpeta en SharePoint y enlace oficial. |
| P6 | GitFlow y commits (§6, §7) | 🟡 | Ramas `feature/*`, PR por cambio, pipeline con `main`/`develop`/`release/*`. | Creación de `develop` y convención de commits en el repo `ar-az-apih`. |
| P8 | Pentest y red privada/WAF en producción (§13) | ❌ | Variables `red_privada`/`waf` listas. | Coordinar el pentest antes del 27-11. |

## D. Residuos: cerrados o presentación por naturaleza

1. **Ajustes, eventos, presentaciones y plantillas**: ✅ resuelto. Se guardan solo con `apih_guardar_ajuste`, que valida la clave, el permiso (`cfgU:` solo su dueño o Administra; `cfg`/`ptema` quien gobierna), los rangos de los umbrales, el tipo y el tamaño; la escritura genérica de `APIH_Config` responde 403. Prueba: `api/test/ajustes.test.ts` y e2e `ajuste-srv`.
2. **Gating de la interfaz** (`puedeGobernar`, `esMia`): presentación. Solo oculta botones; el servidor autoriza igual cada comando.
3. **Ajuste personal de importancia**: ✅ resuelto. El ajuste (`apih_ajustar_paso`, solo −20/0/15/30) lo guarda el servidor y `apih_cielo` entrega `base`, `aj` y `pts` (0–100); el navegador ya no suma ni acota.
4. **Filtro de área de pantalla** y **exportación a Excel/PNG/PDF**: presentación. Se arman en el navegador con datos que la API ya autorizó.
5. `fieldsOf` y el resto de la API de escritura de dominio del transporte: ✅ eliminados (código muerto).
6. **Vista previa de «cargar archivo de proyecto»**: ✅ resuelto con `apih_importar_proyecto` (simulación y aplicación en el servidor).

## E. Lo que no se pudo comprobar desde este repositorio

Inicio de sesión real con Entra ID y Teams · Azure SQL real (adaptador y migraciones) · `tofu plan`/`apply` · Azure DevOps (pipeline) · Power BI · concurrencia real · pentest.
