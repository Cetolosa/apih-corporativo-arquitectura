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
| Riesgos | riesgos | página por exposición + matriz como totales |
| Decisiones, Cambios, Comité | cada una la suya | página por fecha |
| Compromisos | compromisos, comités, iniciativas | página por fecha |
| Bitácora | bitácora, iniciativas | página por fecha descendente |
| Calendario | hitos, comités, decisiones, riesgos | solo el rango de fechas visible |
| Mi cocina | iniciativas, hitos, compromisos, comités, riesgos, bitácora | resumen propio de la persona |
| Capacidad, Hoja de ruta, Presentaciones | varias | agregados calculados en el servidor |
| Ficha | una iniciativa | lo de esa iniciativa, por pestaña |

## `apih_lista_hitos`
Filtros propios: `q`, `cat`, `est` (over, soon, ok, done), `ini`, `resp`. Orden: pendientes por fecha, luego completados. Devuelve además `semanas` (pendientes en las próximas 10).

## Estado y límites
- Ninguna pantalla usa todavía esta lectura.
- El almacén actual lee todas las filas y filtra en la aplicación: **la forma de la respuesta escala; la consulta aún no** (etapa 2).
- Falta en la respuesta la lista de iniciativas del filtro «Todas las iniciativas»: se resolverá con un buscador paginado.
