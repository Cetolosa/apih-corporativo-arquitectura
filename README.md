# APIH Corporativo · Arquitectura

Versión corporativa de APIH con la arquitectura de tres capas que pidió TI:

| Capa | Tecnología | Carpeta |
|---|---|---|
| SPA (publicable en Teams) | HTML/JS sin dependencias de servidor, login con Microsoft Entra ID (MSAL) | `web/` |
| API de dominio | TypeScript · Node 20 · Fastify · autorización por rol/área/monto | `api/` |
| Datos | Azure SQL (T-SQL, migraciones versionadas) | `db/azure-sql/` |
| Infraestructura | Terraform (azurerm) | `infra/terraform/` |

Este repositorio es la contraparte del prototipo `apih-prototipo-arquitectura` (Supabase). Las reglas de negocio que allí viven en
funciones `apih_*` de PostgreSQL aquí están portadas a TypeScript con las mismas pruebas de contrato.

Estado y matriz de cumplimiento de los requisitos de TI: `docs/cumplimiento-ti.md`.
