# Traspaso de trabajo y estado (29-10-2026)

Documento para retomar el trabajo desde otra cuenta o sesión sin contexto previo.
Responsable: Christian Tolosa (Aramark Chile). Revisores de TI: José Curihuinca (arquitectura), Antonio Vital Díaz.

## 1. Principio que manda

**Lo mínimo es cumplir lo que pidió TI** (revisión de José y los 17 hallazgos de Antonio, más la Política de Desarrollo de Software). Los porcentajes de cobertura (p. ej. 95 %) **no** son un requisito: TI solo pidió informe de cobertura, JUnit y e2e en el CI. Todo lo demás es extra y no debe crecer sin pedirlo Christian.

Instrucción vigente de Christian: **no debe quedar ninguna mención de «comprar vs construir»** en ningún documento ni repositorio.

## 2. Dónde está el trabajo

Repositorio: `Cetolosa/apih-corporativo-arquitectura`. Rama base de la entrega: `feature/v2-sin-logica-front` (7080b08). Sobre ella hay **4 ramas apiladas** (cada una parte de la anterior), todas publicadas, sin PR ni merge:

| Orden | Rama | Último commit | Contenido |
|---|---|---|---|
| 1 | `fix/v2-validacion-campos` | af31f65 | V2: los 8 comandos con `p_datos` rechazan campos fuera del catálogo (`exigirCampos`) |
| 2 | `fix/v2-pipeline-artefacto` | 44fa23b | V4/V6: imagen única promovida, plan y apply separados, plantilla Dev/Prod |
| 3 | `fix/v2-reglas-unicas` | 43837d9 | V5: sin literales de negocio en la SPA, `lint-front` más estricto |
| 4 | `fix/v2-adaptador-sql` | 7fc2369 (+ este documento) | V3: pruebas del adaptador Azure SQL y de concurrencia; retiro de «comprar vs construir» |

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

Detalle completo, fila por fila, en `docs/checklist-ti.md` (34 ítems: ✅ 14 · 🟡 13 · ❌ 5 · ➖ 2).

| Punto | Estado | Resumen |
|---|---|---|
| V1 Autorización | ✅ | Rol, área y monto se resuelven en la API en cada solicitud |
| V2 Validación de contrato | 🟡 | Campos fuera de catálogo rechazados con 400 en los 8 comandos; falta esquema formal por comando |
| V3 Concurrencia SQL | 🟡 ⏳ | `sp_getapplock` exclusivo en transacción, no SERIALIZABLE. 14 pruebas con doble de `mssql`. La prueba de integración con SQL real **no se ha ejecutado** |
| V4 Build reproducible | ✅ ⏳ | Locks, versiones fijas, imagen construida una vez y promovida. No probado en Azure DevOps ni con Docker |
| V5 Reglas duplicadas | 🟡 | Parámetros en una sola fuente (`CFG_DEF`). **Falta** la vista previa de importación JSON (ver §4) |
| V6 Pipeline | ✅ ⏳ | `azure-pipelines.yml` + `pipelines/desplegar.yml`; no ejecutado en Azure DevOps |
| V7–V15 | ✅/🟡/➖ | Ver checklist |
| V16 Pruebas/JUnit/cobertura | 🟡 | Cobertura 53 % líneas, sin umbral (TI no lo pidió) |
| V17 Higiene de repo | 🟡 | README único, `.gitattributes` |

Lo que sigue en ❌ depende de TI, no del código: revisión de Arquitectura (P2/J8), ambiente QA (P3), carpeta SharePoint (P4), pentest y red privada/WAF en producción (P8).

## 4. Pendientes técnicos (en orden de prioridad)

1. **Cerrar V5 (propuesto a Christian, sin respuesta aún).** La vista previa de «cargar archivo de proyecto» en `web/js/06-administracion.js` valida y decide en el navegador (tipos, rangos, pertenencia de hitos/riesgos y la regla «riesgo crítico sin mitigación se omite», `prob × imp ≥ umbral`). Solución: comando de servidor `apih_importar_proyecto` con modo simulación (`?simular=true`), reutilizando la regla de `api/src/domain/ciclo.ts`; la SPA solo muestra el resultado. Con pruebas en `api/test` y un e2e. Ajustar V5 a ✅ en el checklist.
2. **Decidir con Christian** si se quitan de las ramas los extras que TI no pidió (pruebas del adaptador SQL, job `sql` del CI, opciones nuevas de `tools/migrar.mjs`, cobertura) o se conservan. No quitar nada sin su respuesta.
3. **PR:** una por rama (4 PR encadenados) o una sola desde `fix/v2-adaptador-sql` hacia `feature/v2-sin-logica-front`. Christian no ha elegido; no abrir ni fusionar hasta que lo haga.
4. **Ejecutar en un entorno con Docker** el job `sql` (`api/test/azuresql.integ.test.ts`, variable `SQL_TEST_SERVER`) y `docker build` de la API; hoy ninguno está verificado.

## 5. Pendientes que dependen de TI / Christian

- Crear en Azure DevOps (repo `ar-az-apih`): *service connection*, grupos de variables `apih-dev` y `apih-prod`, ambientes con aprobadores; primera ejecución en dev. No aprobar producción antes de la revisión de Arquitectura, el pentest y QA (producción prevista 27-11).
- Decisión de TI: bloqueo de aplicación vs SERIALIZABLE (V3).
- Convención de módulos y estado remoto de Terraform; `tofu plan/apply` en dev (OpenTofu no está instalado en el entorno de desarrollo, no se ejecutó).
- Entra/Teams reales, Azure SQL real y Power BI: no verificados.
- Christian envía el correo a José (Para José, Cc Antonio y Jaime sin nombrarlo) desde su correo corporativo, **después** de subir el ZIP `ar-az-apih.zip` al repo de Azure DevOps. Borrador en el Project de claude.ai «Iniciativas corporativas y temporal» (`traspaso-ti/01_respuesta_revision_ti_borrador.md`).

## 6. Reglas del repositorio que hay que respetar

- `tools/lint-terminos.mjs` falla si aparece un término vetado (lista en la propia herramienta). Antes de confirmar cambios, correr `npm run lint:terminos`; si falla, reformular el texto señalado.
- Sin lógica de negocio en la SPA: reglas, umbrales y cálculos van en la API (`lint-front` lo vigila).
- Escritura de dominio solo por comandos `apih_*`; la escritura genérica de listas responde 403.
- Un cambio por rama/PR; commits pequeños y descriptivos.

## 7. Fuera de este repositorio

- **Repositorio del prototipo** `Cetolosa/apih-prototipo-arquitectura` (público, `docs/ti`): aún contiene el documento de comparación comprar/construir. **Retirarlo** antes de enviar el correo a José (el correo ya no lo menciona). También contiene el correo corporativo de Christian en seed y pruebas; decidir si se deja.
- **Project de claude.ai «Iniciativas corporativas y temporal»**: notas de estado (`arquitectura-backend-unico/01_v2_sin_logica_front.md` ya refleja 34 ítems y sin «comprar vs construir»; este documento es la referencia más reciente).

## 8. Primer paso sugerido al retomar

1. Clonar y correr las verificaciones de §2.
2. Preguntar a Christian las tres decisiones abiertas de §4 (V5, extras, PR).
3. Mientras responde, avanzar con el punto 1 de §4 (importación en el servidor), que es el único pendiente técnico de lo pedido por TI.
