# Mapa de controles · NIST SP 800-171 r2 e ISO/IEC 27034 (borrador)

**Estado:** borrador preparado por Sistemas BISE para revisión del área de Seguridad (checklist TI, P7). No es una certificación:
indica qué controles cubre la aplicación, con evidencia en este repositorio, y cuáles dependen de la plataforma Azure o de procesos de TI.

**Responsable** — **App**: lo implementa APIH (código, pruebas). **Plataforma**: Azure/Entra según `infra/terraform`, lo opera TI.
**Org**: proceso o política de Aramark, fuera del alcance de la aplicación.

**Estado** — ✅ implementado con evidencia · ⏳ implementado, por validar en dev/producción · 🔲 pendiente · ➖ no aplica.

## 1. NIST SP 800-171 r2 (por familia)

| Control | Requisito (resumen) | Resp. | Cómo se cumple | Evidencia | Estado |
|---|---|---|---|---|---|
| 3.1.1 | Limitar el acceso a usuarios autorizados | App + Plataforma | Solo tokens de Entra válidos (firma, `aud`, `iss`, `tid`); sin grupo `APIH-<entorno>-*` la API responde 403. App de Entra con asignación requerida. | `api/src/http/auth.ts`, `api/test/http.test.ts` | ⏳ |
| 3.1.2 | Limitar a las transacciones permitidas | App | Rol (admin/editor/lector) + áreas + proyectos asignados, resueltos en el servidor por comando. Listas de dominio solo por comandos; escritura genérica 403. | `docs/arquitectura.md` (Una sola vía de escritura), `api/test/robustez.test.ts`, `ajustes.test.ts` | ✅ |
| 3.1.3 | Controlar el flujo de información | App | Montos ocultos al leer sin `ve_montos` y conservados al guardar; vistas `bi.*` muestran montos solo al grupo BI. | `V004__permisos.sql`, pruebas de contrato | ✅ |
| 3.1.5 | Mínimo privilegio | App + Plataforma | Identidad administrada de la API sin `ALTER` ni modificación de auditoría; roles por grupo; Administra solo para gestión. | `V004__permisos.sql`, `infra/terraform` | ⏳ |
| 3.1.7 | Impedir funciones privilegiadas a no privilegiados y auditarlas | App | Comandos de administración (usuarios, importación, auditoría, «Ver como») exigen admin y quedan en auditoría. | `api/src/commands/acceso.ts`, `api/test/http.test.ts` | ✅ |
| 3.1.8 | Limitar intentos de inicio de sesión fallidos | Plataforma | Lo aplica Entra ID (bloqueo inteligente); la aplicación no maneja contraseñas. | Configuración del tenant | ⏳ |
| 3.1.10–11 | Bloqueo y término de sesión | Plataforma | Vigencia del token y acceso condicional de Entra; desactivar a una persona en Usuarios corta el acceso de inmediato. | `docs/arquitectura.md` (Roles) | ⏳ |
| 3.1.12–14 | Acceso remoto controlado y por puntos gestionados | Plataforma | HTTPS solo; en producción Front Door + WAF y la API solo acepta `X-Azure-FDID`. | `infra/terraform` (`waf`, `red_privada`) | ⏳ |
| 3.3.1–2 | Registros de auditoría y trazabilidad por usuario | App | `apih.auditoria` de solo-agregar (quién, qué, cuándo, campos); bitácora por iniciativa; id de correlación `X-Request-Id`. | `api/test/nucleo.test.ts`, e2e `his1` | ✅ |
| 3.3.8 | Proteger la auditoría | App + Plataforma | La identidad de la API no puede actualizar ni borrar auditoría (salvo completar `campos` del último cambio); auditoría de Azure SQL a Log Analytics. | `V004__permisos.sql`, `infra/terraform` | ⏳ |
| 3.4.1–2 | Línea base y configuración segura | App + Plataforma | Infraestructura solo por Terraform; esquema solo por migraciones versionadas con huella SHA-256. | `tools/migrar.mjs`, CI `tofu validate` | ✅ |
| 3.4.3–5 | Control de cambios | App + Org | Un cambio por PR, CI obligatorio (tipos, pruebas, e2e, paridad, términos vetados), revisión antes de `main`. | `.github/workflows/ci.yml`, `azure-pipelines.yml` | ✅ |
| 3.4.6–8 | Funcionalidad mínima / sin servicios innecesarios | App | Sin integraciones externas salvo el inicio de sesión de Microsoft; CSP estricta; e2e `sin-externos`. | `web/staticwebapp.config.json`, `tools/lint-terminos.mjs` | ✅ |
| 3.5.1–2 | Identificar y autenticar usuarios y dispositivos | Plataforma | Entra ID (MSAL / Teams); la API se autentica en SQL con identidad administrada. | `api/src/http/auth.ts`, `api/src/store/azuresql.ts` | ⏳ |
| 3.5.3 | Autenticación multifactor | Plataforma | Acceso condicional de Entra (MFA) definido por TI. | Política del tenant | 🔲 |
| 3.5.7–10 | Gestión y protección de contraseñas | ➖ | La aplicación no almacena ni transmite contraseñas. | `docs/arquitectura.md` | ➖ |
| 3.6.1–2 | Respuesta a incidentes | Org + App | Plan de continuidad y soporte (borradores); logs con id de correlación para investigar. | `docs/continuidad-operacional.md`, `docs/plan-soporte.md` | 🔲 (firma de TI) |
| 3.8.x | Protección de medios | Plataforma | Cifrado en reposo de Azure SQL (TDE) por defecto; sin almacenamiento local de datos en la SPA salvo preferencias. | `infra/terraform` | ⏳ |
| 3.11.1–3 | Evaluación de riesgos y vulnerabilidades | Org + App | Revisión de TI (17 hallazgos atendidos), pruebas de defensas en CI; pentest antes de producción. | `docs/checklist-ti.md` | 🔲 (pentest) |
| 3.12.1–4 | Evaluación de controles y plan de seguridad | Org | Este mapa, `docs/arquitectura.md` y la revisión de Arquitectura (J8/P2). | — | 🔲 |
| 3.13.1 | Proteger las comunicaciones en los límites | Plataforma | Front Door + WAF; SQL con punto de conexión privado y sin acceso público en producción. | `infra/terraform` | ⏳ |
| 3.13.2 | Principios de diseño seguro | App | Tres capas; reglas solo en el servidor; transacción por solicitud (SERIALIZABLE + bloqueo); validación de entrada por catálogo de campos. | `docs/arquitectura.md`, `api/src/store/azuresql.ts` | ✅ |
| 3.13.8 | Cifrado en tránsito | App + Plataforma | HTTPS con HSTS; `encrypt: true` hacia SQL sin confiar en certificados autofirmados en producción. | `api/src/http/app.ts`, `azuresql.ts` | ✅ |
| 3.13.10 | Gestión de claves | Plataforma | Sin secretos en el repositorio ni en la configuración: identidad administrada; claves de Azure gestionadas por la plataforma. | `infra/terraform`, revisión de secretos en CI | ✅ |
| 3.13.11 | Criptografía validada | Plataforma | TLS y TDE de Azure (módulos validados FIPS 140 según Microsoft). | Documentación de Azure | ⏳ |
| 3.14.1 | Corregir fallas a tiempo | Org + App | Dependencias fijadas (`package-lock.json`), imagen reconstruida en cada versión; plan de soporte define plazos. | `api/Dockerfile`, `docs/plan-soporte.md` | 🔲 (plazos) |
| 3.14.2–3 | Protección contra código malicioso y alertas | Plataforma | Escaneo de imágenes en ACR / Defender for Cloud según defina TI. | — | 🔲 |
| 3.14.6–7 | Monitoreo del sistema | Plataforma + App | Logs de la API y SQL en Log Analytics; sondas `/salud` y `/listo`. | `infra/terraform`, `api/src/http/app.ts` | ⏳ |

Familias **3.2** (concienciación y capacitación), **3.7** (mantenimiento), **3.9** (seguridad del personal) y **3.10** (protección física) son de la organización y de la plataforma Azure; la aplicación no agrega requisitos propios.

## 2. ISO/IEC 27034 (seguridad de aplicaciones)

| Elemento | Qué pide | Cómo se aborda en APIH | Estado |
|---|---|---|---|
| ONF (marco normativo de la organización) | Políticas y requisitos de seguridad de aplicaciones de la empresa | Se toman los requisitos de TI (revisión de Arquitectura, checklist §2–§27) como ONF vigente. | 🔲 (confirmar con Seguridad) |
| Contexto y nivel de confianza objetivo | Clasificar la aplicación y sus datos | Datos internos de gestión de proyectos; montos como dato restringido (permiso `ve_montos`). Propuesta: nivel de confianza **medio**. | 🔲 (validar) |
| ANF (marco normativo de la aplicación) | Subconjunto de controles aplicables a APIH | Sección 1 de este documento + `docs/arquitectura.md`. | ⏳ |
| ASC (controles de seguridad de la aplicación) | Controles con su verificación | Autenticación Entra, autorización por comando, montos ocultos, auditoría de solo-agregar, CSP, validación de entrada, transacción SERIALIZABLE, robustez de todos los comandos (sin errores 500). Cada uno con prueba automática en CI. | ✅ |
| Ciclo de vida seguro | Seguridad en diseño, construcción, pruebas, despliegue y operación | Diseño: ADR y arquitectura · Construcción: un cambio por PR, guardas de CI (`lint-front`, `lint-terminos`) · Pruebas: unitarias, contrato, e2e, robustez · Despliegue: Terraform + migraciones con huella · Operación: continuidad y soporte. | ⏳ |
| Verificación y auditoría de la aplicación | Evidencia de que los ASC funcionan | Reportes JUnit y cobertura del CI (`test-results/`); pentest antes de producción. | 🔲 (pentest) |

## 3. Pendientes para cerrar P7

1. Seguridad confirma el marco normativo (ONF) y el nivel de confianza objetivo.
2. TI define MFA/acceso condicional (3.5.3), escaneo de imágenes (3.14.2–3) y plazos de corrección (3.14.1).
3. Pentest y revisión de Arquitectura antes del 27-11 (3.11, 3.12).
4. Validar en dev los controles marcados ⏳.
