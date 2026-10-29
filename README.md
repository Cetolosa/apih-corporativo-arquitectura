# APIH Corporativo · Arquitectura

Versión corporativa de APIH con la arquitectura de tres capas que pidió TI:

| Capa | Tecnología | Carpeta |
|---|---|---|
| SPA (publicable en Teams) | HTML/JS sin compilación, inicio de sesión con Microsoft Entra ID (MSAL; ventana de autenticación en Teams) | `web/` |
| API de dominio | TypeScript · Node 22 · Fastify · autorización por rol/área/monto | `api/` |
| Datos | Azure SQL (T-SQL, migraciones versionadas, vistas para Power BI) | `db/azure-sql/` |
| Infraestructura | Terraform / OpenTofu (azurerm, azuread) | `infra/terraform/` |

Es la contraparte corporativa del prototipo `apih-prototipo-arquitectura`: mismas funciones, mismos nombres de comando (`apih_*`), misma interfaz.

## Paridad con el Prototipo

Este repositorio y [`apih-prototipo-arquitectura`](https://github.com/Cetolosa/apih-prototipo-arquitectura) son funcionalmente equivalentes. **Todo cambio parte en el Prototipo y se traspasa al Corporativo en la misma entrega**; el CI lo verifica con `node tools/paridad.mjs`. Detalle en [docs/paridad.md](docs/paridad.md).

## Documentación

- [`docs/checklist-ti.md`](docs/checklist-ti.md) · checklist exhaustivo de la revisión de TI (José Curihuinca, Antonio Vital y política), con estado y lo pendiente.
- [`docs/cumplimiento-ti.md`](docs/cumplimiento-ti.md) · matriz de cumplimiento de los requisitos de TI, con evidencia y estado.
- [`docs/arquitectura.md`](docs/arquitectura.md) · Documento de Arquitectura (Anexo 1): capas, una sola vía de escritura, rutas, seguridad y roles.
- [`docs/continuidad-operacional.md`](docs/continuidad-operacional.md) · [`docs/plan-soporte.md`](docs/plan-soporte.md) · borradores para revisión de TI.
- [`docs/despliegue.md`](docs/despliegue.md) · paso a paso, fechas (dev 04-11, prod 27-11) y listas de verificación.
- [`docs/portabilidad.md`](docs/portabilidad.md) · equivalencias con el prototipo y diferencias conocidas.
- [`docs/openapi.json`](docs/openapi.json) · contrato de la API (generado desde el código).

## Probar en local (sin Azure)

```bash
npm ci && (cd api && npm ci)
npm run local            # http://localhost:8765/ · SPA + API en memoria, acceso de desarrollo (sin Entra)
npm run test:ci          # pruebas de la API con JUnit y cobertura (nucleo, http, contrato)
npm run lint:front       # la SPA no contiene lógica de negocio
npm run e2e              # regresión de navegador (39 pruebas) contra la API real; requiere `npx playwright install chromium`
npm run lint:terminos    # falla si aparecen términos vetados
npm run db:seco          # huellas de las migraciones
```

El acceso de desarrollo (`Bearer dev:correo:grupo`) y el almacén en memoria **no arrancan en producción**.

## Estructura

```
web/                SPA (index.html, js/, css/, vendor/ = MSAL y SDK de Teams), teams/ = plantilla del manifiesto
api/                API (src/commands, src/domain, src/store, src/http) y sus pruebas (test/)
db/azure-sql/       migraciones V001–V004 (esquema, catálogo, vistas BI, permisos)
infra/terraform/    recursos de Azure y registros/grupos de Entra
tools/              migrar, config-web, teams-paquete, lint-terminos, lint-front, servir-local, correr-e2e
azure-pipelines.yml pipeline de Azure DevOps (repositorio ar-az-apih): construir → artefacto único → dev → producción
tests/e2e/          pruebas de navegador (Playwright)
```
