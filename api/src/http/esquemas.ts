/* V2 · Esquema formal (JSON Schema) de los argumentos de cada comando.
 * Una sola definición: la usa la API para rechazar argumentos desconocidos o de tipo incorrecto (400, antes de
 * ejecutar) y la usa openapi.ts para publicar el contrato. Las reglas de negocio siguen en los comandos; el
 * contenido de p_datos se valida contra el catálogo de campos por lista (exigirCampos). */
import { ApihError, type Obj } from '../lib/j.js';

type Esquema = Obj;
const N = (t: string | string[]): Esquema => ({ type: [...(Array.isArray(t) ? t : [t]), 'null'] });
const TXT = (max = 4000): Esquema => ({ ...N('string'), maxLength: max });
const ID: Esquema = { ...N('string'), maxLength: 64 };
const BOOL: Esquema = { ...N(['boolean', 'string']), maxLength: 5, pattern: '^(true|false|t|f)$' };   // los comandos aceptan true/'true'
const NUM: Esquema = { ...N(['number', 'string']), maxLength: 30 };
const FECHA: Esquema = { ...N('string'), maxLength: 10 };
const OBJ: Esquema = N('object');
const LISTA = (max = 2000): Esquema => ({ ...N('array'), maxItems: max });

/** Tipo de cada argumento p_* (el mismo nombre significa lo mismo en todos los comandos) */
export const ARGUMENTOS: Record<string, Esquema> = {
  p_id: ID, p_ini: ID, p_email: { ...N('string'), maxLength: 254 }, p_lista: { ...N('string'), maxLength: 40 },
  p_ref: ID, p_col: { ...N('string'), maxLength: 40 }, p_tipo: TXT(40), p_estado: TXT(40), p_fase: TXT(80), p_to: TXT(80),
  p_de: TXT(80), p_a: TXT(80), p_accion: TXT(40), p_tema: TXT(120), p_origen: TXT(120), p_nombre: TXT(200),
  p_nota: TXT(), p_motivo: TXT(), p_desc: TXT(), p_impacto: TXT(), p_resolucion: TXT(), p_texto: TXT(),
  p_rev: { ...N(['string', 'number']), maxLength: 40 }, p_fecha: FECHA, p_fnue: FECHA,
  p_simular: BOOL, p_forzar: BOOL, p_rebase: BOOL, p_completado: BOOL, p_aplicar: BOOL, p_sin_novedades: BOOL,
  p_en_pres: BOOL, p_visto: BOOL, p_reprogramar: BOOL,
  p_valor: { ...N(['boolean', 'string', 'object', 'array']), maxLength: 5 },   // marca (true/'true') o, en apih_guardar_ajuste, el valor de la clave
  p_pnue: NUM, p_gastado: NUM,
  p_clave: TXT(220), p_k: TXT(120), p_aj: NUM, p_tarea: OBJ,
  p_filtros: OBJ, p_cursor: TXT(200), p_limite: NUM,
  p_datos: OBJ, p_antes: OBJ, p_version: TXT(40), p_ff: OBJ, p_reglas: OBJ, p_item: OBJ,
  p_grupo: TXT(20), p_items: LISTA(), p_ids: { ...LISTA(), items: { type: 'string', maxLength: 64 } },
  p_archivo: { ...N(['string', 'object']), maxLength: 2_000_000 },
};

/** Excepciones por comando: el mismo nombre con un tipo más estrecho */
const PROPIOS: Record<string, Record<string, Esquema>> = { apih_comite_marcar: { p_valor: BOOL } };

/** Argumentos de cada comando: [permitidos, obligatorios] */
const C = (permitidos: string, obligatorios = ''): [string[], string[]] => [permitidos.split(' ').filter(Boolean), obligatorios.split(' ').filter(Boolean)];
export const COMANDO_ARGS: Record<string, [string[], string[]]> = {
  apih_defaults: C(''), apih_contexto: C(''), apih_usuarios: C(''), apih_personas: C(''), apih_calculos: C(''), apih_cielo: C('p_filtros'), apih_mantener: C(''), apih_trabajo: C('p_filtros'),
  apih_ver_como: C('p_email'), apih_solicitar_acceso: C('p_nombre'), apih_desactivar_usuario: C('p_email', 'p_email'), apih_guardar_usuario: C('p_email p_datos p_antes', 'p_email p_datos'),
  apih_etapas: C('p_id', 'p_id'), apih_plan_cambio_fase: C('p_id p_to', 'p_id p_to'), apih_aprobar_propuesta: C('p_id p_forzar p_nota', 'p_id'),
  apih_transicion: C('p_id p_fase p_estado p_forzar p_motivo p_nota p_reprogramar p_rev p_antes', 'p_id'), apih_reabrir: C('p_id p_nota', 'p_id'),
  apih_nota_fase: C('p_ini p_fase p_nota p_antes', 'p_ini p_fase'), apih_fases_fechas: C('p_id p_ff p_antes', 'p_id'), apih_congelar_base: C('p_id p_rebase', 'p_id'),
  apih_fase_cascada: C('p_accion p_de p_a', 'p_accion'),
  apih_guardar_comite: C('p_id p_datos p_antes', 'p_datos'), apih_comite_agregar: C('p_id p_col p_item', 'p_id p_col'), apih_comite_quitar: C('p_id p_col p_ref p_antes', 'p_id p_col p_ref'),
  apih_comite_marcar: C('p_id p_col p_ref p_valor', 'p_id p_col p_ref'), apih_comite_cerrar: C('p_id', 'p_id'), apih_comite_armar: C('p_id p_tipo', 'p_id'), apih_comite_sugerido: C('p_id p_ini', 'p_id'),
  apih_guardar_decision: C('p_id p_datos p_antes', 'p_datos'), apih_resolver_decision: C('p_id p_estado p_resolucion p_fecha p_aplicar', 'p_id p_estado'),
  apih_solicitar_cambio: C('p_ini p_tipo p_desc p_motivo p_impacto p_fnue p_pnue', 'p_ini'), apih_resolver_cambio: C('p_id p_estado p_nota p_antes', 'p_id p_estado'),
  apih_guardar_cambio: C('p_id p_datos p_antes', 'p_id p_datos'),
  apih_guardar_riesgo: C('p_id p_datos p_antes', 'p_datos'), apih_guardar_compromiso: C('p_id p_datos p_antes', 'p_datos'),
  apih_hito_estado: C('p_id p_completado', 'p_id'), apih_guardar_hito: C('p_id p_datos p_antes', 'p_datos'),
  apih_guardar_subfase: C('p_ini p_id p_datos p_antes', 'p_ini p_datos'), apih_eliminar_subfase: C('p_ini p_id', 'p_ini p_id'),
  apih_cargar_lote: C('p_origen p_ini p_items p_simular', 'p_items'), apih_importar_iniciativas: C('p_items p_simular', 'p_items'), apih_importar_proyecto: C('p_ini p_archivo p_simular p_version', 'p_ini p_archivo'),
  apih_registrar_consumo: C('p_id p_gastado p_nota p_antes', 'p_id'), apih_confirmar_consumo: C('p_id p_antes', 'p_id'),
  apih_guardar_iniciativa: C('p_id p_tipo p_datos p_antes', 'p_datos'), apih_eliminar_iniciativa: C('p_id', 'p_id'), apih_eliminar: C('p_id p_lista', 'p_id p_lista'),
  apih_guardar_documento: C('p_ini p_id p_datos p_antes', 'p_ini p_datos'), apih_quitar_documento: C('p_id', 'p_id'),
  apih_comentar: C('p_ini p_tema p_texto p_en_pres', 'p_texto'),
  apih_nota_guardar: C('p_id p_datos p_antes', 'p_datos'), apih_nota_estado: C('p_id p_estado'), apih_nota_visto: C('p_ids p_visto', 'p_ids'), apih_nota_eliminar: C('p_id'),
  apih_pres_evaluar: C('p_items p_reglas'), apih_pres_marcar: C('p_items', 'p_items'), apih_pres_aplicar_reglas: C('p_items p_reglas'),
  apih_aplicar_rag: C('p_id', 'p_id'), apih_accion_recuperacion: C('p_id', 'p_id'), apih_recordar_avance: C('p_id', 'p_id'), apih_avance_auto: C('p_id', 'p_id'),
  apih_hoja_ruta_guardar: C('p_id p_datos p_antes', 'p_id p_datos'),
  apih_guardar_ajuste: C('p_clave p_valor p_version', 'p_clave p_valor'), apih_ajustar_paso: C('p_k p_aj', 'p_k p_aj'), apih_guardar_tarea: C('p_tarea', 'p_tarea'), apih_tarea_estado: C('p_id p_accion', 'p_id p_accion'),
  apih_actualizacion_semanal: C('p_id p_datos p_sin_novedades p_antes', 'p_id'),
  apih_lista_hitos: C('p_filtros p_cursor p_limite'),
  apih_lista_iniciativas: C('p_filtros p_cursor p_limite'),
  apih_lista_portafolio: C('p_filtros p_cursor p_limite'),
  apih_lista_tablero: C('p_filtros p_cursor p_limite'),
  apih_lista_cronograma: C('p_filtros p_cursor p_limite'),
  apih_lista_roadmap: C('p_filtros p_cursor p_limite'),
  apih_lista_calendario: C('p_filtros p_cursor p_limite'),
  apih_lista_bitacora: C('p_filtros p_cursor p_limite'),
  apih_lista_riesgos: C('p_filtros p_cursor p_limite'),
  apih_lista_ficha: C('p_filtros p_cursor p_limite'),
  apih_lista_registros: C('p_filtros p_cursor p_limite'),
  apih_contadores: C('p_filtros'), apih_tenedores_cartera: C('p_filtros p_cursor p_limite'),
  apih_responsables: C(''),
  apih_iniciativas_de: C('p_filtros'),
  apih_inicio: C('p_filtros'),
  apih_finanzas: C('p_ids p_grupo'),
  apih_pantalla_capacidad: C('p_filtros'),
  apih_pantalla_hojaruta: C('p_filtros'),
  apih_pantalla_analisis: C('p_filtros'),
  apih_pantalla_resumen: C('p_filtros'),
  apih_lista_decisiones: C('p_filtros p_cursor p_limite'),
  apih_lista_cambios: C('p_filtros p_cursor p_limite'),
  apih_lista_compromisos: C('p_filtros p_cursor p_limite'),
};

/** JSON Schema del cuerpo de un comando */
export function esquemaDe(nombre: string): Esquema | null {
  const c = COMANDO_ARGS[nombre]; if (!c) return null;
  return { type: 'object', additionalProperties: false, required: c[1], properties: Object.fromEntries(c[0].map(k => [k, PROPIOS[nombre]?.[k] ?? ARGUMENTOS[k]])) };
}

const tipoDe = (v: any): string => (v === null ? 'null' : Array.isArray(v) ? 'array' : typeof v);
const fallo = (msg: string, campo: string): never => { throw new ApihError(msg, '22023', campo); };

/** Valida el cuerpo contra el esquema del comando (subconjunto de JSON Schema que usa este archivo) */
export function validarArgs(nombre: string, cuerpo: any): void {
  const e = esquemaDe(nombre);
  if (!e) return fallo(`el comando ${nombre} no tiene esquema`, '');
  if (tipoDe(cuerpo) !== 'object') return fallo('el cuerpo debe ser un objeto', '');
  for (const k of Object.keys(cuerpo)) if (!Object.hasOwn(e.properties, k)) fallo(`argumento desconocido «${k}» en ${nombre}`, k);
  for (const k of e.required) if (!Object.hasOwn(cuerpo, k) || cuerpo[k] === null) fallo(`falta el argumento «${k}» en ${nombre}`, k);
  for (const [k, v] of Object.entries(cuerpo)) {
    const s = e.properties[k], t = tipoDe(v);
    if (!s.type.includes(t)) fallo(`«${k}» debe ser ${s.type.filter((x: string) => x !== 'null').join(' o ')}`, k);
    if (t === 'string' && s.maxLength !== undefined && (v as string).length > s.maxLength) fallo(`«${k}» supera ${s.maxLength} caracteres`, k);
    if (t === 'string' && s.pattern && !new RegExp(s.pattern).test(v as string)) fallo(`«${k}» no tiene un valor admitido`, k);
    if (t === 'array') {
      if (s.maxItems !== undefined && (v as any[]).length > s.maxItems) fallo(`«${k}» supera ${s.maxItems} elementos`, k);
      if (s.items) for (const x of v as any[]) if (tipoDe(x) !== s.items.type || (s.items.maxLength && String(x).length > s.items.maxLength)) fallo(`«${k}» tiene elementos inválidos`, k);
    }
  }
}
