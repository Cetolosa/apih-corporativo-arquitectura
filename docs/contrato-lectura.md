# Contrato de lectura por pantalla (etapa 1 del plan para 1 millón)

Regla: cada pantalla pide al servidor **una página y sus totales**; nunca la lista completa.

## Forma común
- Entrada: `p_filtros` (globales: `area`, `tipo`, `persona`; más los propios), `p_cursor`, `p_limite` (100 por defecto, máximo 200).
- Salida: `filas`, `cursor` (nulo al final), `total` (filas que cumplen los filtros), `totales` (contadores de la pantalla).
- Permisos y montos se resuelven en el servidor.

## Pantallas (listas que hoy recorre cada una en el navegador)
| Pantalla | Listas que usa hoy | Lectura que la reemplaza |
|---|---|---|
| Inicio, Análisis | iniciativas, riesgos, hitos, decisiones | resumen: totales + los N primeros de cada bloque |
| Iniciativas, Tablero, Roadmap, Gantt, Fases | iniciativas (e hitos) | página de iniciativas con su resumen de hitos |
| Hitos | hitos, iniciativas | `apih_lista_hitos` (**implementada**) |
| Riesgos | riesgos | `apih_lista_riesgos` (**implementada**, V015): página por exposición, con matriz y totales |
| Decisiones, Cambios | cada una la suya | `apih_lista_decisiones`, `apih_lista_cambios` (**implementadas**, V016) |
| Comité | comités | página por fecha |
| Compromisos | compromisos, comités, iniciativas | `apih_lista_compromisos` (**implementada**, V016), con los puntos de acta |
| Bitácora | bitácora, iniciativas | `apih_lista_bitacora` (**implementada**, V012): por fecha descendente; filtros `tipos`, `ini`, `tema`, `q`, `area`; aún sin filtro por persona |
| Calendario | hitos, comités, decisiones, riesgos | solo el rango de fechas visible |
| Mi cocina | iniciativas, hitos, compromisos, comités, riesgos, bitácora | resumen propio de la persona |
| Capacidad, Hoja de ruta, Presentaciones | varias | agregados calculados en el servidor |
| Ficha | una iniciativa | lo de esa iniciativa, por pestaña |

## `apih_lista_riesgos`
Filtros: globales `area`, `tipo`, `persona`; de la tabla `q`, `ini`, `estado`, `cat`, `dueno`, `nivel`, `prob`, `imp`, `ocultarCerrados` (sí por defecto). Orden: mayor exposición primero. Devuelve `totales` (abiertos, cerrados, por nivel, exposición, en mitigación), `matriz` 5×5 de abiertos, `porCategoria`, `porIniciativa` (6 mayores) y `duenos`. El nivel crítico respeta el umbral propio de quien lidera. Medido a 1.000.000: lecturas 57–932 ms; guardar 28 ms (primero en frío, 2,4 s).

## `apih_lista_decisiones`, `apih_lista_cambios`, `apih_lista_compromisos`
Filtros: globales `area`, `persona`; de la tabla `q`, `ini` (`__gen` = sin iniciativa), `tipo`, `estado` (por defecto Pendiente, Solicitado o Abierto; vacío = todos). Compromisos acepta `vista` (`debo` por defecto, `deben`, `todos`) e incluye las acciones y compromisos de las actas (`src: com`, con comité y posición). Orden: abiertos primero, por fecha. Devuelve `filas`, `cursor`, `total` y los contadores (`porTipo`, `totales`, `vistas`). El título de una iniciativa que la persona no ve no se entrega ni sirve para buscar.

**Filtro por persona en Iniciativas, Gantt, Roadmap y Bitácora** (`p_filtros.inis`, opcional): iniciativas en que participa la persona, enviadas por la pantalla (máx. 5.000); acota filas y totales. Sin las listas la pantalla usa esta lectura; si el resultado no cabe en una página, ofrece «Cargar más» (aprobado 27-12-2026).

**Contadores, Inicio, resumen ejecutivo, Análisis, Capacidad y Hoja de ruta con filtro por persona:** la pantalla envía las mismas `p_filtros.inis` y la base resuelve con sus índices; sin ellas (o sobre 5.000) se usa el cálculo sobre las listas.

## `apih_lista_portafolio` (tabla de Iniciativas)
Filtros: global `area`; de la tabla `tipo` (`prj`, `prop`), `q` (inicio de palabra en código, nombre, líder, sponsor, proveedor y descripción), `fase`, `estado`, `rag`, `tini`, `prio`, `resp`, `hideDone`; `orden` (`id`, `titulo`, `lider`, `fase`, `estado`, `rag`, `prioridad`, `avance`, `afase`, `desv`, `hitosn`, `inicioPlan`, `finPlan`, `presupuesto`) y `dir` (1 o -1). Devuelve por fila el `registro`, sus cálculos (`calc`, como en `apih_calculos`), `afase` e `hitos` (listos, total, próximo); además `total`, `totales` (presupuesto, gastado y beneficio por moneda; `avance` promedio de proyectos; `atrasados` según la tolerancia de quien lidera) y `universo` (proyectos, propuestas, responsables).

Cada fila trae `calc` con `avance` y `desv` solamente. **Estado (V019):** Azure SQL lee del resumen guardado por iniciativa (`apih.iniciativa_resumen`), que se recalcula en la misma transacción de cada guardado; la desviación se completa al consultar. Disparadores anotan en `apih.resumen_pendiente` todo lo que cambia; **mientras quede algo pendiente, la lectura usa el cálculo completo** (tras aplicar V019 sobre datos existentes, se calculan 200 por cada guardado de iniciativa, hito o configuración; la carga completa se hace con `npm run resumir`, que se puede cortar y repetir). Cambiar las fases de la metodología marca todas como pendientes. Faltan en la respuesta: puntaje, días en fase y agrupación. V020 agrega beneficio y atrasados (deja todos los resúmenes pendientes de recálculo).

## `apih_lista_tablero` (Tablero por fase)
Filtros: global `area`; `tipo`, `q`, `resp`, `hideDone` y `limites` (tarjetas pedidas por fase; 50 por defecto, máximo 500). Devuelve `columnas` (por fase: `total`, `propuestas`, `afase` promedio), `filas` (las primeras tarjetas de cada columna, por código), `total` y `propuestas`. Nunca incluye Stand By. La vista «Tarjetas», el filtro global por persona y `PRES_MIO` siguen con carga completa. V021 agrega el índice de los conteos.

## `apih_lista_cronograma` (Gantt y Fases)
Filtros: global `area`; `tipo`, `q`, `fases` (`all`, `live`, `act`, `pipe`), `group` (`area`, `fase` o vacío). Iniciativas con inicio y fin, sin canceladas ni Stand By, ordenadas por grupo, inicio y código; cursor y 100 por página; `total`. La escala de tiempo y las flechas de dependencia se calculan sobre las filas cargadas. El enfoque de una iniciativa en el Gantt y el filtro por persona usan la carga completa (V022).

## `apih_lista_roadmap` (Roadmap)
Filtros: global `area`; `tipo`, `q`, `hideDone`, `lane` (`area`, `lider`, `fase` o vacío), `desde` (primer día del primer trimestre visible). `filas`: entregas cuyo fin proyectado cae en los cuatro trimestres, por carril, fin y código; 100 por página. `carriles` (cantidad y presupuesto por moneda), `entregas` (por trimestre), `antes` y `despues` son de todo lo filtrado. El carril por categoría y el filtro por persona usan la carga completa (V023).

## `apih_lista_calendario` (Calendario)
Filtros: `desde`, `hasta` (la grilla, hasta 62 días), `listaDesde`, `listaHasta` (el detalle: el mes o un día), `tipos` (`Hito`, `Entrega`, `Vencimiento`), global `area`, `ini`. `dias`: por fecha, cantidad y los primeros 4 eventos; `filas`: el detalle por fecha, origen y código, 100 por página; `total` del detalle; `universo`: eventos de los tipos elegidos en cualquier fecha; `filtrados`: los que además pasan área e iniciativa. Comités, ciclos y eventos propios los pone la pantalla. En Azure SQL se resuelve con índices por fecha (V024); la pantalla mezcla los eventos locales y «Mes completo» y el filtro por persona usan la carga completa.

## `apih_lista_hitos`
Filtros propios: `q`, `cat`, `est` (over, soon, ok, done), `ini`, `resp`. Orden: pendientes por fecha, luego completados. Devuelve además `semanas` (pendientes en las próximas 10).

`q` busca por inicio de palabra en el nombre del hito y el título de la iniciativa (V017); al buscar, `total` se cuenta hasta 10.000 (`totalMinimo`).

## Estado y límites
- Etapa 5 (25-12): Hitos, Riesgos, Decisiones, Cambios, Compromisos y Bitácora usan estas lecturas cuando el servidor las ofrece. La SPA **sigue cargando todo** al abrir: faltan Inicio, Análisis, Iniciativas y sus vistas, Comité, Calendario, Mi cocina, Capacidad, Hoja de ruta, Presentaciones, Ficha y exportaciones.
- La bitácora con filtro por persona usa la carga completa.
- Etapa 2 (V010): en Azure SQL la consulta usa las tablas indexadas `apih.hitos`, `apih.iniciativas` e `apih.iniciativa_areas`, mantenidas por disparador. 
- Etapa 3 (V011): totales y semanas salen de la vista indexada `apih.v_hitos_resumen`; con filtro de persona, iniciativa, responsable o texto, o con perfil restringido a proyectos, se cuentan las filas filtradas. Medido a 1.000.000: páginas 60–700 ms; guardar un hito 150–160 ms (primero en frío, 1,9 s). **Deuda:** buscar un texto poco frecuente recorre todo (5,6 s): requiere índice de texto completo. La CI corre 100.000 (`APIH_VOLUMEN=1000000` para repetir el millón).
- Etapa 4, bitácora (V012), medida a 1.000.000: páginas habituales 50–450 ms; publicar 111 ms. **Deuda:** filtro por área 2,3 s, perfil restringido a proyectos 5,5 s, texto 3,7–12,7 s. Sin filtro por persona.
- Búsqueda de la bitácora (V014): por inicio de palabra, todas las escritas deben aparecer, en el texto, autor, tema o título de la iniciativa. Índice propio `apih.bitacora_palabras`, actualizado al guardar. Al buscar, `total` se cuenta hasta 10.000; si hay más, llega `totalMinimo: true`.
- El almacén en memoria calcula sobre todas las filas; es la referencia contra la que se compara Azure SQL.
- El filtro «Todas las iniciativas» es un buscador (`apih_lista_iniciativas`, V018): `q` por inicio de palabra del código o título, filtros `area`, `tipo`, `persona`, `sb` (incluye Stand By; lo usan los formularios) (líder), sin Stand By; 20 por consulta, total hasta 10.000. **Sin medir** con volumen.
- Etapa 4, trámites (V016), medida a 1.000.000 de compromisos más 100.000 decisiones y 100.000 cambios: guardar 58 ms (primero en frío, 4 s); lecturas 44–792 ms. **Deuda:** «lo que debo» 1,6 s (primera lectura tras la carga) y filtro por persona 1,2 s.
- Búsqueda de hitos (V017), medida a 1.000.000: 241–428 ms (antes 5,6 s); el resto de las páginas 46–544 ms; editar 68 ms, crear 85 ms, primero en frío 2,0 s. La deuda de texto de la etapa 3 queda resuelta.

## `apih_lista_registros` (registros por código)

Lo que una pantalla cita sin tener la lista completa. `p_filtros`: `listas` (Proyectos, Propuestas, Hitos, Riesgos, Decisiones, Cambios, Compromisos) e `ids` (hasta 200). Devuelve `filas` `{ id, lista, registro, puedeEditar }` solo de lo visible para quien llama, sin montos para quien no los ve; lo inexistente u oculto simplemente no viene. Sin cursor. Primer uso: decisiones del acta en Comité.

## `apih_lista_ficha` (panel y ficha de una iniciativa)

`p_filtros.ini`. Devuelve en `filas` la iniciativa, todos sus hitos, riesgos, decisiones, cambios y compromisos, sus 25 entradas de bitácora más recientes y las iniciativas de las que depende, con los permisos y montos de las listas. Si la iniciativa no es visible, no devuelve nada. Pendiente: «Habilita a» (dependencia inversa) usa lo que el navegador tenga.

Con `p_filtros.inis` (hasta 50) en vez de `ini`: solo los hitos, riesgos, decisiones, cambios y compromisos de esas iniciativas (sin ellas) y, si viene `desde`, su bitácora a partir de esa marca. Lo usa Mi cocina con las que lidera la persona.

## Búsqueda global

La barra superior la responde el servidor con las lecturas de portafolio, riesgos, hitos y decisiones (9 por lista), por inicio de palabra; un código exacto se pide con `apih_lista_registros`. Las subfases se buscan solo en lo cargado en el navegador. Los hitos de iniciativas en Stand By o canceladas no aparecen por nombre (sí por código).

## Presentaciones

Una presentación admite hasta 200 iniciativas; sobre ese tope no se arma ni se exporta y pide filtrar por área o elegir proyectos. Las copias guardadas no cambian.

## `apih_responsables` (filtro «Responsable»)

Sin argumentos. Devuelve los nombres distintos (ordenados) de responsables de hitos, dueños de riesgos y solicitantes de decisiones que la persona ve. Los de iniciativas, comités y usuarios los pone la pantalla. Con esto el filtro no necesita las listas completas.

## `apih_iniciativas_de` (filtro por persona)

`p_filtros.persona`. Devuelve los códigos de las iniciativas en que esa persona responde un hito, es dueña de un riesgo o solicita una decisión, sobre lo que quien pregunta ve. Con esto «sus proyectos» se arma sin las listas completas.

## `apih_contadores` (contadores del menú)

`p_filtros {area, persona}` → `{propuestas, riesgos, hitos, compromisos, cambios, decisiones}` sobre lo que la persona ve, con las reglas que hoy aplica la pantalla (igualdad probada de extremo a extremo). Cálculo de referencia que recorre las listas: falta la consulta indexada y que el menú lo use.

## `apih_inicio` (pantalla Inicio)

`p_filtros {area, persona}` → indicadores, montos por moneda, conteos por fase, estado y RAG, top de riesgos y proyectos críticos, hitos, decisiones, trimestres del roadmap y hasta 200 códigos de «Salud del portfolio» (igualdad con la pantalla probada de extremo a extremo). No incluye «Mi trabajo» ni las alertas. Cálculo de referencia que recorre las listas: falta la consulta indexada y que la pantalla lo use.

## `apih_pantalla_capacidad` (Capacidad)

`p_filtros {area, persona, abierta}` → `{meses, gente, candidatas}`: la carga por líder de `apih_calculos.capacidad` con la cantidad de proyectos (`np`); la lista `ps` (título, fase, RAG; hasta 200) solo de la persona `abierta`. Solo quienes tienen alguno dentro del filtro, y hasta 4 propuestas candidatas por puntaje. Azure SQL lo agrega desde el resumen (V025).

## `apih_pantalla_hojaruta` (Hoja de ruta)

`p_filtros {area, persona}` → `{ids, total}`: las prioritarias vigentes que la persona ve, ordenadas por nivel de atención, hasta 200. Azure SQL las toma del resumen (V026). El agregador de prioritarias usa `apih_lista_iniciativas`.

## `apih_pantalla_analisis` (Análisis)

`p_filtros {area, persona, sev, grupo}` → `{filas, n, total, porSev, porGrupo}`: hasta 200 hallazgos, los más severos primero; `total`, `porSev` y `porGrupo` cuentan todos los del filtro global, `n` los que además cumplen `sev` y `grupo`. Respeta las reglas desactivadas. Azure SQL lo arma con las cuatro lecturas indexadas; el cálculo sobre las listas es la referencia.

## `apih_pantalla_resumen` (resumen ejecutivo de Análisis)
Filtros `area` y `persona`. Devuelve las cifras y listas cortas con que la pantalla redacta el texto (hasta 10 proyectos cerrados, 4 hitos, 4 focos, 4 riesgos, 6 decisiones y 6 próximos hitos). En Azure SQL sale de las tablas indexadas (la misma consulta que Inicio).

## `apih_cielo` acotado (V032)

`p_filtros: { inis: [...], persona: '' }` (hasta 200 iniciativas). Lee solo esas iniciativas y las de la persona que llama y de `persona`; `proy`, `hist`, `pasos`
e `impecables` salen de esas, `personas` (racha y nivel) solo de quien llama y de `persona`, y el porcentaje de la cartera sale del resumen de tenedores (V031).
Cada dato es igual al del cálculo completo. Sin `inis`, o sin resúmenes al día, se calcula todo.
La pantalla lo usa mientras no tenga las listas: pide lo propio y, al dibujarlos, los demás proyectos que muestre (los últimos 400 vuelven en cada relectura);
«Salón de chefs» usa `apih_tenedores_cartera`. Sin medir con volumen.

## Sondeo y relectura completa
La pantalla sondea `/stamp`: `actualizado` es la última entrada de auditoría y `n` cuenta las escrituras hechas fuera de la API (V033: cualquier conexión sin `appName = apih-api` sobre `apih.registros` o `apih.perfiles`). Si cambia solo `actualizado` se releen los registros indicados por `/cambios`; si cambia `n`, o cambia el día, se relee todo. Ya no hay relectura cada 10 minutos. Una carga hecha con los disparadores desactivados (p. ej. `BULK INSERT` sin `FIRE_TRIGGERS`) no se detecta: tras ella hay que correr con disparadores, como ya exigen las tablas indexadas.
