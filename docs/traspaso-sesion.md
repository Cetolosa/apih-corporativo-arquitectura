# Traspaso de trabajo y estado (29-10-2026)

Documento para retomar el trabajo desde otra cuenta o sesión sin contexto previo.
Responsable: Christian Tolosa (Aramark Chile). Revisores de TI: José Curihuinca (arquitectura), Antonio Vital Díaz.

## 0. Paridad con el Prototipo (29-10)

Prototipo y Corporativo son funcionalmente equivalentes y **todo cambio parte en el Prototipo** (ver `docs/paridad.md`). PR: Prototipo #49 (`paridad-corporativo` → `main`) y Corporativo #3 (`paridad-corporativo` → `fix/v2-adaptador-sql`), ambos con CI en verde y sin fusionar; se fusionan juntos.

## 1. Principio que manda

**Lo mínimo es cumplir lo que pidió TI** (revisión de José y los 17 hallazgos de Antonio, más la Política de Desarrollo de Software). Los porcentajes de cobertura (p. ej. 95 %) **no** son un requisito: TI solo pidió informe de cobertura, JUnit y e2e en el CI. Todo lo demás es extra y no debe crecer sin pedirlo Christian.

Instrucción vigente de Christian: **no debe quedar ninguna mención de la comparación de alternativas de adquisición** (documento `docs/ti/03_*` del prototipo) en ningún documento ni repositorio.

## 2. Dónde está el trabajo

Repositorio: `Cetolosa/apih-corporativo-arquitectura`. Rama base de la entrega: `feature/v2-sin-logica-front` (7080b08). Sobre ella hay **4 ramas apiladas** (cada una parte de la anterior), todas publicadas. **PR único #2** (`fix/v2-adaptador-sql` → `feature/v2-sin-logica-front`), sin fusionar:

| Orden | Rama | Último commit | Contenido |
|---|---|---|---|
| 1 | `fix/v2-validacion-campos` | af31f65 | V2: los 8 comandos con `p_datos` rechazan campos fuera del catálogo (`exigirCampos`) |
| 2 | `fix/v2-pipeline-artefacto` | 44fa23b | V4/V6: imagen única promovida, plan y apply separados, plantilla Dev/Prod |
| 3 | `fix/v2-reglas-unicas` | 43837d9 | V5: sin literales de negocio en la SPA, `lint-front` más estricto |
| 4 | `fix/v2-adaptador-sql` | 7698a2b | V3: pruebas del adaptador Azure SQL y de concurrencia; V5: `apih_importar_proyecto` (vista previa en el servidor) |

La última rama contiene todo lo anterior. **Trabajar siempre sobre `fix/v2-adaptador-sql`** (o ramas nuevas que salgan de ella).

### Cómo clonar y retomar

```bash
git clone https://github.com/Cetolosa/apih-corporativo-arquitectura.git
cd apih-corporativo-arquitectura
git fetch origin
git checkout -b fix/v2-adaptador-sql origin/fix/v2-adaptador-sql
npm ci && (cd api && npm ci)
```

Si el clon es de una sola rama (`--single-branch`), `git fetch origin '+refs/heads/*:refs/remotes/origin/*'` trae las demás.

### Cómo verificar que todo sigue en verde

```bash
npm run lint:front        # sin lógica de negocio en la SPA
npm run lint:terminos     # vetoa términos prohibidos (ver §6)
(cd api && npm run test:ci)   # 59+ pruebas API, JUnit y cobertura (≈53 % líneas)
npm run e2e               # 39 pruebas Playwright con servidor local y almacén en memoria
npm run db:seco           # migraciones en seco
```

## 3. Estado por punto de TI

Detalle completo, fila por fila, en `docs/checklist-ti.md` (34 ítems: ✅ 17 · 🟡 10 · ❌ 5 · ➖ 2).

| Punto | Estado | Resumen |
|---|---|---|
| V1 Autorización | ✅ | Rol, área y monto se resuelven en la API en cada solicitud |
| V2 Validación de contrato | ✅ | Catálogo de campos y esquema JSON por comando (`esquemas.ts`), publicado en OpenAPI |
| V3 Concurrencia SQL | ✅ ⏳ | Transacciones SERIALIZABLE + `sp_getapplock` exclusivo (PR #9). Pruebas con doble de `mssql`; la prueba de integración con SQL real sigue sin correr en verde (job informativo). |
| V4 Build reproducible | ✅ ⏳ | Locks, versiones fijas, imagen construida una vez y promovida. No probado en Azure DevOps ni con Docker |
| V5 Reglas duplicadas | ✅ | Parámetros en una sola fuente (`CFG_DEF`); «Completar con archivo» lo decide el servidor (`apih_importar_proyecto`, `p_simular`) |
| V6 Pipeline | ✅ ⏳ | `azure-pipelines.yml` + `pipelines/desplegar.yml`; no ejecutado en Azure DevOps |
| V7–V15 | ✅/🟡/➖ | Ver checklist |
| V16 Pruebas/JUnit/cobertura | ✅ | Cobertura 64,6 % líneas / 63,5 % ramas, umbral 62/60 en CI, aviso con el % en cada ejecución; `robustez.test.ts` (ningún comando responde 500) (PR #10) |
| V17 Higiene de repo | 🟡 | README único, `.gitattributes` |

Lo que sigue en ❌ depende de TI, no del código: revisión de Arquitectura (P2/J8), ambiente QA (P3), carpeta SharePoint (P4), pentest y red privada/WAF en producción (P8).

## 4. Pendientes técnicos

Decisiones de Christian (29-10): V5 hecho; **se conservan** los extras no pedidos (pruebas del adaptador SQL, job `sql`, opciones de `tools/migrar.mjs`), declarados como opcionales en el PR; **un solo PR** (#2).

1. Esperar el CI del PR #2 (en la sesión en la nube el registro npm está bloqueado: las pruebas solo corren en CI). Si falla, leer las anotaciones del job.
2. **Ejecutar en un entorno con Docker** el job `sql` (`api/test/azuresql.integ.test.ts`, variable `SQL_TEST_SERVER`) y `docker build` de la API; hoy ninguno está verificado.

## 5. Pendientes que dependen de TI / Christian

- Crear en Azure DevOps (repo `ar-az-apih`): *service connection*, grupos de variables `apih-dev` y `apih-prod`, ambientes con aprobadores; primera ejecución en dev. No aprobar producción antes de la revisión de Arquitectura, el pentest y QA (producción prevista 27-11).
- V3 resuelto con SERIALIZABLE + bloqueo de aplicación (PR #9); V9 con tiempos de 15 s/5 s y a lo más 2 reintentos cortos ante errores transitorios. P7: borrador `docs/mapa-controles-seguridad.md` para Seguridad (PR #11).
- Convención de módulos y estado remoto de Terraform; `tofu plan/apply` en dev (OpenTofu no está instalado en el entorno de desarrollo, no se ejecutó).
- Entra/Teams reales, Azure SQL real y Power BI: no verificados.
- Christian envía el correo a José (Para José, Cc Antonio y Jaime sin nombrarlo) desde su correo corporativo, **después** de subir el ZIP `ar-az-apih.zip` al repo de Azure DevOps. Borrador en el Project de claude.ai «Iniciativas corporativas y temporal» (`traspaso-ti/01_respuesta_revision_ti_borrador.md`).

## 6. Reglas del repositorio que hay que respetar

- `tools/lint-terminos.mjs` falla si aparece un término vetado (lista en la propia herramienta). Antes de confirmar cambios, correr `npm run lint:terminos`; si falla, reformular el texto señalado.
- Sin lógica de negocio en la SPA: reglas, umbrales y cálculos van en la API (`lint-front` lo vigila).
- Escritura de dominio solo por comandos `apih_*`; la escritura genérica de listas responde 403.
- Un cambio por rama/PR; commits pequeños y descriptivos.

## 7. Fuera de este repositorio

- **Repositorio del prototipo** `Cetolosa/apih-prototipo-arquitectura` (público, `docs/ti`): el documento `docs/ti/03_*` se retiró de `main` (bfd95c4, decisión de Christian: solo `main`); sigue en el historial, en las ramas `feature/pruebas-ti` e `iter5a-pruebas-ti` y en los PR.
- **Project de claude.ai «Iniciativas corporativas y temporal»**: notas de estado (`arquitectura-backend-unico/01_v2_sin_logica_front.md` ya refleja 34 ítems; este documento es la referencia más reciente).

## 8. Primer paso sugerido al retomar

1. Revisar el CI del PR #2.
