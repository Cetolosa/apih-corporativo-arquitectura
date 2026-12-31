# Despliegue y puesta en marcha

Fechas acordadas con TI: **dev 04-11-2026** · **producción 27-11-2026**.

## 1. Requisitos previos (TI)

- Suscripción de Azure y permisos para crear recursos y registros de aplicación en Entra (o que TI entregue los grupos ya creados: `crear_grupos = false`).
- Un grupo de Entra de DBA/TI para administrar SQL (`sql_admin_object_id`). El servidor SQL **solo** admite autenticación Entra.
- Estado remoto de Terraform (storage account con acceso por Entra); ajustar `backend` en `versions.tf` según el estándar de TI.
- (Opcional) dominio propio para la SPA (`dominio_spa`) y grupo de Entra para Power BI (`grupo_bi`).

## 2. Infraestructura (Terraform)

```bash
cd infra/terraform
cp envs/dev.tfvars.example envs/dev.tfvars    # completar subscription_id, tenant_id, sql_admin_*
tofu init
tofu plan  -var-file=envs/dev.tfvars
tofu apply -var-file=envs/dev.tfvars
tofu output                                    # api_url, spa_url, entra_*_client_id, entra_api_scope, sql_*, acr_servidor…
```

Crea: grupo de recursos, Log Analytics, ACR, identidad administrada de la API, Azure SQL (solo Entra, auditoría), Container App,
Static Web App, registros de aplicación de la API y la SPA (con consentimiento previo) y los tres grupos de acceso.
`terraform` y `tofu` son equivalentes para estos archivos.

## 3. Base de datos (migraciones)

```bash
node tools/migrar.mjs --servidor <sql_servidor> --base <sql_base> \
  --var IDENTIDAD_API=<nombre de la identidad administrada> --var GRUPO_BI=<grupo de Power BI>
```

Se ejecuta con la identidad de Entra de quien lo corre (`az login`) o la del pipeline. Es idempotente: aplica solo lo nuevo, guarda la
huella de cada migración y se niega a continuar si una ya aplicada fue modificada. **Nunca** se cambia el esquema a mano: se agrega `V005__…sql`.

## 4. API

```bash
cd api && docker build -t <acr_servidor>/apih-api:<versión> . && docker push <acr_servidor>/apih-api:<versión>
az containerapp update -n <container_app> -g <resource_group> --image <acr_servidor>/apih-api:<versión>
az containerapp job update -n <job_tenedores> -g <resource_group> --image <acr_servidor>/apih-api:<versión>
```

**Tarea diaria de tenedores (V031).** `<job_tenedores>` corre a las 04:30 UTC y recalcula los tenedores de cada proyecto («Salón de chefs» y «Meta del equipo»).
Tras instalar o cargar datos, lanzarla una vez: `az containerapp job start -n <job_tenedores> -g <resource_group>`. Desde la medianoche hasta que termina la del día se
muestran las cifras de ayer (V034). Si ayer no terminó, o tras cambiar la configuración o las tolerancias propias, esas cifras se calculan leyendo todo (correcto, pero lento con mucho volumen). Sin medir su duración con volumen.

Verificación: `GET <api_url>/salud` (200) y `GET <api_url>/listo` (200 = llega a la base).
Variables de la API (las fija Terraform): `APIH_ENTORNO`, `APIH_AUTH=entra`, `ENTRA_TENANT_ID`, `ENTRA_API_AUDIENCIA`, `ENTRA_GRUPO_ADMIN|EDITOR|LECTOR`,
`SQL_SERVIDOR`, `SQL_BASE`, `APIH_CORS_ORIGENES`, `APIH_FRONTDOOR_ID` (producción).

## 5. SPA

```bash
export APIH_TENANT_ID=$(tofu output -raw entra_tenant_id) APIH_SPA_CLIENT_ID=$(tofu output -raw entra_spa_client_id) \
       APIH_API_SCOPE=$(tofu output -raw entra_api_scope)  APIH_API_URL=$(tofu output -raw api_url)
node tools/config-web.mjs --salida dist/web
npx @azure/static-web-apps-cli deploy dist/web --deployment-token "$(az staticwebapp secrets list -n "$(tofu output -raw spa_nombre)" -g "$(tofu output -raw resource_group)" --query properties.apiKey -o tsv)"
```

`config-web.mjs` genera `apih-config.js` y agrega el origen de la API a la CSP. No hay secretos en la SPA.

## 6. Teams

```bash
export TEAMS_APP_ID=<GUID nuevo> APIH_SPA_URL=$(tofu output -raw spa_url) APIH_API_URL=$(tofu output -raw api_url)
node tools/teams-paquete.mjs        # dist/apih-teams.zip
```

Subir `apih-teams.zip` al Centro de administración de Teams (o a «Cargar una aplicación personalizada» en dev). La pestaña personal
abre la SPA; el inicio de sesión usa la ventana de autenticación de Teams.

## 7. Personas y Power BI

1. Agregar a las personas a `APIH-<entorno>-Administra | Edita | Lee`.
2. El primer ingreso crea el perfil. Administra completa áreas, cargo y permiso de montos en **Administración → Usuarios**.
3. Power BI: conectar a `<sql_servidor>`, base `<sql_base>`, esquema `bi` (vistas `iniciativas`, `hitos`, `riesgos`, `decisiones`, `cambios`, `auditoria`), con una cuenta del grupo BI.

## Lista de verificación · dev (04-11)

- [ ] `tofu apply` sin errores; `tofu output` entrega los valores del punto 5.
- [ ] Todas las migraciones de `db/azure-sql/migraciones` aplicadas; `SELECT * FROM dbo.__apih_migraciones`.
- [ ] La tarea diaria tiene la misma imagen que la API y su primera corrida terminó en `Succeeded`.
- [ ] `/salud` y `/listo` en 200.
- [ ] Ingreso real con Entra: persona de cada grupo; una persona sin grupo recibe «sin acceso».
- [ ] Un editor no ve ni edita fuera de sus áreas; sin permiso de montos no ve montos.
- [ ] Pestaña dentro de Teams (escritorio y web) con inicio de sesión.
- [ ] Importar el JSON de iniciativas (con «simular» primero) y exportar un respaldo.
- [ ] Auditoría: un cambio queda en `apih.auditoria`; la API no puede borrarlo (`DELETE` falla).
- [ ] Power BI lee `bi.*`; los montos solo con el grupo BI.
- [ ] Carga: 2 000 registros y 20 usuarios simultáneos sin errores de bloqueo.

## Lista de verificación · producción (27-11)

- [ ] `envs/prod.tfvars` con `red_privada = true` y `waf = true`; `tofu plan` revisado por TI.
- [ ] La API solo responde por el Front Door (acceso directo al Container App → 403; `/salud` y `/listo` abiertos solo para sondas).
- [ ] SQL sin acceso público (solo punto de conexión privado); auditoría y retención de respaldo activas.
- [ ] Reglas del WAF en modo prevención.
- [ ] **Pentest** de TI sobre SPA y API (alcance mínimo: autorización por rol/área/monto —IDOR por `id` y por `lista`—, validación de tokens, inyección en importación JSON, CSP/XSS en campos de texto, fuga de montos en `GET /registros` y en `bi.*`, límites de tamaño y de tasa). Hallazgos críticos y altos cerrados antes de abrir a usuarios.
- [ ] Grupos definitivos (`grupos_existentes`) y revisión de miembros.
- [ ] Alertas en Log Analytics (5xx, latencia, fallos de `/listo`).
- [ ] Plan de reversión: imagen anterior de la API (`az containerapp update --image …:<anterior>` y `az containerapp job update --image …:<anterior>`) y restauración de punto en el tiempo de SQL.

## Pipeline (Azure DevOps · repositorio `ar-az-apih`)

`azure-pipelines.yml` define la etapa **Construir** (API: tipos, pruebas con JUnit y cobertura, contrato OpenAPI; calidad: términos vetados, `lint-front`, migraciones; SQL Server real en contenedor: migraciones desde cero sin V004 y pruebas de integración, bloqueante; e2e; Terraform fmt/validate) y dos artefactos que se construyen **una sola vez**:

- `apih`: fuentes verificadas (API, SPA, migraciones, Terraform, herramientas).
- `apih-imagen`: la imagen de la API (`docker save`) con su id (`imagen-id.txt`).

Luego **Dev** y **Producción** usan la misma plantilla (`pipelines/desplegar.yml`), solo cambian los parámetros (`red_privada`, `waf`, réplicas y retención de logs):

1. **Plan**: `tofu plan` con las variables del grupo del ambiente (sin archivos `.tfvars` de ejemplo); publica solo `plan.txt` para revisarlo; el plan binario queda en el almacén del estado.
2. **Infraestructura** (etapa aparte): el ambiente de Azure DevOps pide aprobación antes de iniciarla y aplica **ese mismo plan**.
3. **Aplicación** (etapa aparte, con su propia aprobación): migraciones hacia adelante → la imagen se carga desde el artefacto, se verifica que su id es el construido, se sube al ACR y se actualizan la Container App y la tarea diaria `caj-…-tenedores` (no hay `docker build` ni `az acr build` en el despliegue) → SPA (con la configuración del ambiente), paquete de Teams y sondas `/salud` y `/listo` → primera corrida de la tarea diaria, que debe terminar en `Succeeded` en 30 minutos (si no, la etapa falla; la imagen y la SPA ya quedaron publicadas).

Para activarlo, TI debe crear:
1. Dos *service connections* de Azure con federación de identidad, `sc-apih-dev` y `sc-apih-prod` (si usan otros nombres, se cambian en `azure-pipelines.yml`). Su identidad debe ser miembro del grupo de Entra administrador de SQL (`sql_admin_object_id`), porque ejecuta las migraciones, y tener *Storage Blob Data Contributor* sobre el almacén del estado.
2. Grupos de variables `apih-dev` y `apih-prod` con: `AZURE_SUBSCRIPTION_ID`, `TENANT_ID`, `TF_STATE_RG`, `TF_STATE_SA`, `TF_STATE_CONTAINER`, `TF_STATE_KEY`, `SQL_ADMIN_OBJECT_ID`, `SQL_ADMIN_NOMBRE`, `SQL_GRUPO_BI`, `TEAMS_APP_ID`.
3. Ambientes `apih-dev` y `apih-prod` con aprobadores (Arquitectura, Seguridad, dueño del servicio). Se pide dos veces por ambiente: antes de la infraestructura (con `plan.txt` a la vista) y antes de la aplicación.
4. La cuenta de almacenamiento del estado remoto de Terraform (también guarda el plan binario entre `plan` y `apply`).
5. Para producción, un grupo de ejecutores propio (*agent pool*) `apih-red-privada` (Linux con Docker, Azure CLI, jq y Node) en una red emparejada con `vnet-apih-prod` y enlazada a la zona DNS privada `privatelink.database.windows.net`: SQL no tiene acceso público. El emparejamiento se crea tras el primer `apply` y antes de aprobar la etapa **Aplicación**.
6. Permisos de la identidad de cada *service connection* (a confirmar por TI): *Contributor* y *Role Based Access Control Administrator* (o *User Access Administrator*) sobre la suscripción, por la asignación `AcrPull`; en Microsoft Graph, `Application.ReadWrite.All`, `AppRoleAssignment.ReadWrite.All` y, si Terraform crea los grupos, `Group.ReadWrite.All`, con consentimiento de administrador.
   *Contributor* cubre además actualizar, iniciar y consultar la tarea diaria (`Microsoft.App/jobs`) y usar su identidad administrada. Si TI entrega un rol más acotado, debe incluir leer, escribir e iniciar `Microsoft.App/jobs`, leer sus ejecuciones y `Microsoft.ManagedIdentity/userAssignedIdentities/assign/action` sobre `id-apih-<entorno>-api` (no probado con un rol acotado).
7. Opcionales en el grupo de variables: `CREAR_GRUPOS` (`false` si TI entrega los grupos), `GRUPOS_EXISTENTES` (`{"admin":"<id>","editor":"<id>","lector":"<id>"}`) y `DOMINIO_SPA`. Sin ellos, Terraform crea grupos nuevos y usa el dominio de Static Web Apps.
8. Tiempo de los trabajos: los ejecutores de Microsoft sin paralelismo pagado cortan a los 60 minutos, incluidos los tres trabajos de SQL Server (con un solo paralelo corren uno tras otro).

La etapa de Producción solo corre desde `main` y tras Dev; no debe aprobarse hasta cerrar el pentest. **Nada de esto se ha ejecutado en Azure DevOps**: la primera corrida en dev validará la sintaxis de la plantilla, la federación y el flujo de la imagen.

## Riesgo abierto: el origen de la API es público (decisión de TI)

Con `waf = true`, el WAF está en Front Door, pero la Container App conserva un nombre público (`ca-…azurecontainerapps.io`) alcanzable desde Internet. La única barrera es que la API compara la cabecera `X-Azure-FDID` con el identificador del perfil (`api/src/http/app.ts`):

- El identificador no es una credencial. Quien lo conozca (por accesos al portal, al estado de Terraform o a registros) puede enviar la cabecera directamente al origen y **saltarse el WAF y sus reglas**. El token de Entra y los permisos se siguen exigiendo.
- `/salud` y `/listo` no exigen la cabecera; `/listo` consulta la base, así que se puede llamar sin autenticación y sin pasar por el WAF.

Opciones (ninguna implementada ni probada aquí):

| Opción | Efecto | Costo o condición |
|---|---|---|
| A. [Private Link de Front Door Premium al entorno de Container Apps](https://learn.microsoft.com/en-us/azure/container-apps/front-door-custom-virtual-network-private-link) | Cierra el acceso público (recomendada) | Entorno con perfiles de carga (*workload profiles*), entorno interno o sin acceso público, subred aparte para el punto de conexión y aprobar la conexión; cambia `main.tf` y puede obligar a recrear el entorno. Confirmar región. |
| B. [Restricción de IP en el ingreso](https://learn.microsoft.com/azure/container-apps/ip-restrictions) o NSG en la subred con la etiqueta `AzureFrontDoor.Backend`, [junto con la cabecera](https://learn.microsoft.com/en-us/azure/frontdoor/origin-security) | Solo llegan las redes de Front Door | El ingreso admite rangos IPv4 (CIDR), no etiquetas de servicio: hay que mantener la lista. La variante NSG requiere validar el diseño de red. |
| C. Aceptar el riesgo | Sin cambios | Registrar quién lo acepta; limitar quién puede ver el identificador; incluirlo en el pentest. |

## Cadena de suministro: versiones fijadas

- **Proveedores**: `infra/terraform/.terraform.lock.hcl` fija versión y huella (`linux_amd64`, `windows_amd64`, `darwin_arm64`). Se generó con OpenTofu 1.8.5 desde los archivos publicados en `github.com/opentofu/terraform-provider-*`, verificados contra sus `SHA256SUMS`; no se pudo contrastar con `registry.opentofu.org` (bloqueado en el entorno). El pipeline usa `-lockfile=readonly`. Es un lock de **OpenTofu**: con `terraform` las direcciones son otras y habría que generar el suyo. Actualizar con `tofu init -upgrade` (o `tofu providers lock` por plataforma) en un cambio revisado.
- **Imagen base de la API**: digest en `api/Dockerfile`; no recibe parches sola, hay que actualizarlo periódicamente.
- **Sin fijar**: la imagen de SQL Server de las pruebas (`mcr.microsoft.com/mssql/server:2022-latest`), no se obtuvo su digest desde una fuente verificable.

## Reversión

- API y tarea diaria: volver a la imagen anterior en **ambas** (`az containerapp update` y `az containerapp job update`). SPA: volver a publicar el paquete anterior. Datos: restauración a un punto en el tiempo de Azure SQL; las migraciones son hacia adelante (para deshacer una, se agrega una nueva).
