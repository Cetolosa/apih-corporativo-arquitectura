/* Escritura de filas: lo que en el prototipo hacían los disparadores de `registros` (apih_fila, apih_validar, apih_campos_check,
   apih_propietario, apih_seq, apih_bitacora_sello, apih_aud_*, apih_hito_derivados). Una sola ruta para el cliente y para los comandos. */
import { ApihError, T, has, isArr, isObj, jeq, merge, omit, objOr, arr, rnd, type Obj, err, deny } from '../lib/j.js';
import { ISO, fechaValida, horaChile, hoyChile } from '../lib/fecha.js';
import type { Row } from '../store/types.js';
import { Ctx, jd, jraw } from './ctx.js';
import { avanceCalc, avanceFila, fechaFaseOk, fuera, setRangoPlan } from './plan.js';
import { randomBytes } from 'node:crypto';

const FECHAS = ['inicioPlan', 'finPlan', 'finEst', 'inicioReal', 'finReal', 'fecha', 'fechaReal', 'limite', 'fResol', 'fDec', 'creada', 'actualizada', 'ultimoInforme', 'estadoRev', 'fIdent'];
const LISTAS_LIBRES = ['APIH_Config', 'APIH_Roles', 'APIH_Claves'];
const jdist = (a: any, b: any): boolean => (a === undefined && b === undefined ? false : a === undefined || b === undefined ? true : !jeq(a, b));
const tdist = (a: string | null, b: string | null): boolean => (a === null && b === null ? false : a !== b);

/** apih_validar: formato y dominios de los campos conocidos */
export function validar(lista: string, id: string, j: Obj): void {
  if (!/^APIH_/.test(lista) || LISTAS_LIBRES.includes(lista)) return;
  if (has(j, 'id') && T(j, 'id') !== id) err(`el id del contenido (${T(j, 'id')}) no coincide con el registro (${id})`, 'id');
  for (const k of FECHAS) {
    const v = T(j, k);
    if (v !== null && v !== '') {
      if (typeof j[k] !== 'string' || !ISO.test(v)) err(`${k} debe ser una fecha AAAA-MM-DD`, k);
      if (!fechaValida(v)) err(`${k} no es una fecha válida (${v})`, k);
    }
  }
  const st = (d: string) => T(j, 'estado') ?? d;
  if (lista === 'APIH_Proyectos' && !['En curso', 'Pausado', 'Stand By', 'Finalizado', 'Completado', 'Cancelado'].includes(st('En curso'))) err(`estado de proyecto inválido (${T(j, 'estado')})`, 'estado');
  if (lista === 'APIH_Propuestas' && !['Vigente', 'En espera', 'Stand By', 'Aprobada', 'Rechazada', 'Retirada'].includes(st('Vigente'))) err(`estado de propuesta inválido (${T(j, 'estado')})`, 'estado');
  if (lista === 'APIH_Proyectos' || lista === 'APIH_Propuestas') {
    if (!['Verde', 'Ámbar', 'Rojo'].includes(T(j, 'rag') ?? 'Verde')) err(`RAG inválido (${T(j, 'rag')})`, 'rag');
    const pr = T(j, 'prioridad'); if (!['Alta', 'Media', 'Baja'].includes(pr === null || pr === '' ? 'Media' : pr)) err(`prioridad inválida (${T(j, 'prioridad')})`, 'prioridad');
  }
  if (lista === 'APIH_Decisiones') {
    if (!['Iniciar', 'Acelerar', 'Mantener', 'Pausar', 'Cancelar'].includes(T(j, 'tipo') ?? 'Mantener')) err(`tipo de decisión inválido (${T(j, 'tipo')})`, 'tipo');
    if (!['Pendiente', 'Aprobada', 'Rechazada', 'Diferida'].includes(st('Pendiente'))) err(`estado de decisión inválido (${T(j, 'estado')})`, 'estado');
  }
  if (lista === 'APIH_Cambios' && !['Solicitado', 'Aprobado', 'Rechazado'].includes(st('Solicitado'))) err(`estado de cambio inválido (${T(j, 'estado')})`, 'estado');
  if (lista === 'APIH_Hitos') {
    if ((T(j, 'nombre') ?? '').trim() === '') err('el hito necesita nombre', 'nombre');
    if (has(j, 'completado') && !(typeof j.completado === 'boolean' || j.completado === null)) err('completado debe ser verdadero o falso', 'completado');
  }
  if (lista === 'APIH_Riesgos') {
    for (const k of ['prob', 'imp']) {
      if (has(j, k) && j[k] !== null) {
        if (typeof j[k] !== 'number') err(`${k} debe ser numérico`, k);
        if (j[k] < 1 || j[k] > 5) err(`${k} fuera de 1..5`, k);
      }
    }
  }
}

/** apih_validar_ciclo: coherencia del plan de un proyecto */
export async function validarCiclo(ctx: Ctx, lista: string, j: Obj): Promise<void> {
  if (lista !== 'APIH_Proyectos') return;
  for (const k of ['avanceManual', 'avanceCalc']) {
    if (has(j, k) && j[k] !== null) {
      if (typeof j[k] !== 'number') err(`${k} debe ser numérico`, k);
      if (j[k] < 0 || j[k] > 100) err(`${k} fuera de 0..100`, k);
    }
  }
  const v = j.fasesFechas;
  if (v !== undefined && v !== null) {
    if (!isObj(v)) err('fasesFechas debe ser un objeto', 'fasesFechas');
    const fs = await ctx.fases(false);
    for (const k of Object.keys(v)) {
      if (!fs.includes(k)) err(`fasesFechas trae una fase desconocida (${k})`, 'fasesFechas');
      if (!fechaFaseOk(v[k])) err(`la fase ${k} necesita inicio y fin válidos (AAAA-MM-DD, fin no anterior al inicio)`, 'fasesFechas');
    }
    let prev: string | null = null;
    for (const f of fs) if (has(v, f)) {
      if (prev !== null && v[f].ini <= prev) err(`la fase ${f} debe empezar después de que termine la anterior (${prev})`, 'fasesFechas');
      prev = v[f].fin;
    }
    for (const sf of arr(j.subfases)) {
      const w = v[T(sf, 'fase') ?? ''];
      if (w && fuera(sf, w)) err(`la subfase «${T(sf, 'nombre')}» queda fuera de su fase ${T(sf, 'fase')}`, 'subfases');
    }
  }
}

/** apih_campos_check: una clave que no está en el catálogo se rechaza (salvo que la fila ya la traía) */
async function camposCheck(ctx: Ctx, lista: string, jn: any, jo: Obj | null): Promise<void> {
  if (ctx.interno || ctx.servicio) return;
  const cat = (await ctx.uow.meta()).campos[lista];
  if (!cat || cat.length === 0) return;
  if (!isObj(jn)) return;
  for (const k of Object.keys(jn)) if (!(jo && has(jo, k)) && !cat.includes(k)) err(`campo desconocido «${k}» en ${lista}`, k);
}

/** Datos que el cliente envía a un comando: se rechaza toda clave ajena al catálogo de la lista (apih_campos_check), también cuando el comando después
 *  escribe en modo interno. `permitidas` admite claves de entrada que el comando traduce (p. ej. `areaArr`). */
export async function exigirCampos(ctx: Ctx, lista: string, datos: Obj, permitidas: string[] = []): Promise<void> {
  if (ctx.servicio) return;
  const cat = (await ctx.uow.meta()).campos[lista];
  if (!cat || cat.length === 0) return;
  for (const k of Object.keys(datos)) if (!cat.includes(k) && !permitidas.includes(k)) err(`campo desconocido «${k}» en ${lista}`, k);
}

export interface Resultado { row: Row; nuevo: boolean; anterior: Row | null }

/** Inserta o actualiza una fila aplicando todas las reglas del servidor. */
export async function escribirFila(ctx: Ctx, lista: string, id: string, datos: string): Promise<Resultado> {
  const uow = ctx.uow;
  await ctx.exigirEscritura(lista, id);
  if (!datos.startsWith('p1.')) throw new ApihError('datos debe empezar con «p1.»', '23514');
  const anterior = await uow.row(lista, id);
  const nuevo = !anterior;
  const email = await ctx.email();
  const ahora = uow.ts();
  /* derivado: actualización calculada (avance de un proyecto por sus hitos): no es edición de nadie */
  if (!nuevo && lista === 'APIH_Proyectos' && ctx.derivado) {
    const row: Row = { ...anterior!, datos };
    await uow.put(row, false);
    if (datos !== anterior!.datos) await auditCamposDe(ctx, anterior!, row);
    return { row, nuevo: false, anterior };
  }
  let d = datos;
  /* a_apih_bitacora_sello: la bitácora la firma el servidor */
  if (lista === 'APIH_Bitacora' && !(ctx.interno || ctx.servicio || (await ctx.rol()) === 'admin') && d.charAt(3) === '{') {
    let jb: Obj; try { jb = JSON.parse(d.slice(3)); } catch { jb = {}; }
    if (nuevo) {
      const per = await uow.perfil(email);
      const quien = (per?.nombre ? per.nombre : null) ?? per?.email ?? email;
      const n = uow.now();
      jb = merge(jb, { autor: quien, ts: hoyChile(n) + 'T' + horaChile(n) });
    } else {
      const jo = jd(anterior)!;
      for (const k of ['autor', 'ts', 'tipo', 'ini', 'texto']) { if (jo && has(jo, k)) jb[k] = jo[k]; else delete jb[k]; }
    }
    d = 'p1.' + JSON.stringify(jb);
  }
  /* apih_campos_check */
  let jnRaw: any; let jsonOk = true;
  try { jnRaw = JSON.parse(d.slice(3)); } catch { jsonOk = false; }
  if (jsonOk) await camposCheck(ctx, lista, jnRaw, jd(anterior));
  /* apih_fila */
  const ver = (await ctx.veMontos()) || ctx.servicio || ctx.interno;
  const privilegiado = ctx.interno || ctx.servicio || (await ctx.rol()) === 'admin';
  if (!jsonOk) throw new ApihError(`JSON inválido en ${lista}/${id}`, '22023');
  let jn: any = jnRaw;
  /* apih_ruta_guarda: la hoja de ruta solo se cambia con su comando */
  if ((lista === 'APIH_Proyectos' || lista === 'APIH_Propuestas') && !(ctx.interno || ctx.servicio) && isObj(jn)) {
    const jo0: Obj = jd(anterior) ?? {};
    for (const k of ['prioritaria', 'atencion', 'ruta']) if (jdist(jn[k], jo0[k])) throw new ApihError(`«${k}» se cambia desde la hoja de ruta`, '42501', k);
  }
  const row: Row = { lista, id, datos: d, actualizado: ahora, modificado_por: email, area: anterior?.area ?? null, propietario: nuevo ? email : anterior!.propietario };
  if (!isObj(jn)) {
    if (!['APIH_Config', 'APIH_Roles'].includes(lista)) throw new ApihError(`se esperaba un objeto JSON en ${lista}/${id}`, '22023');
    row.area = null;
    await uow.put(row, nuevo);
    uow.audit({ email, accion: nuevo ? 'insert' : 'update', lista, id_registro: id, area: null });
    return { row, nuevo, anterior };
  }
  if (lista === 'APIH_Proyectos' && jn.estado === 'Completado') jn = { ...jn, estado: 'Finalizado' };   // entrada antigua
  validar(lista, id, jn);
  await validarCiclo(ctx, lista, jn);
  const jo: Obj = nuevo ? {} : objOr(jd(anterior) ?? {});
  if (lista === 'APIH_Proyectos' || lista === 'APIH_Propuestas') {
    if ((T(jn, 'titulo') ?? '') === '') err('titulo obligatorio');
    for (const k of ['presupuesto', 'gastado', 'beneficio', 'ahorroReal', 'avance']) if (has(jn, k) && !(jn[k] === null || typeof jn[k] === 'number')) err(`${k} debe ser numérico`);
    if (typeof jn.avance === 'number' && (jn.avance < 0 || jn.avance > 100)) err('avance fuera de 0..100');
    if (!privilegiado) {
      if (!nuevo) {
        for (const k of ['fase', 'estado', 'estadoMotivo', 'estadoRev', 'faseDesde', 'proyecto', 'propuestaOrigen'])
          if ((T(jn, k) ?? '') !== (T(jo, k) ?? '')) throw new ApihError(`«${k}» solo cambia con «Cambiar etapa» (comando del servidor)`, '42501', k);
      } else {
        const fs0 = await ctx.fases(lista === 'APIH_Propuestas');
        if ((T(jn, 'fase') ?? fs0[0]) !== fs0[0]) throw new ApihError(`una iniciativa nueva empieza en la fase ${fs0[0]}`, '42501', 'fase');
        const est0 = lista === 'APIH_Propuestas' ? 'Vigente' : 'En curso';
        if ((T(jn, 'estado') ?? est0) !== est0) throw new ApihError('una iniciativa nueva empieza en su estado inicial', '42501', 'estado');
        if ((T(jn, 'proyecto') ?? '') !== '' || (T(jn, 'propuestaOrigen') ?? '') !== '') throw new ApihError('el vínculo propuesta-proyecto lo crea la aprobación', '42501');
      }
    }
  }
  /* montos: quien no los ve no puede crearlos ni cambiarlos; se conservan los existentes */
  let toco = false;
  jn = { ...jn };
  /* fecha del último informe de avance: la pone apih_actualizacion_semanal; lo que mande un cliente se ignora */
  if ((lista === 'APIH_Proyectos' || lista === 'APIH_Propuestas') && !(ctx.interno || ctx.servicio)) {
    if (has(jo, 'ultimoInforme')) jn.ultimoInforme = jo.ultimoInforme; else delete jn.ultimoInforme;
  }
  for (const k of (await uow.meta()).claves_monto) {
    if (jdist(jn[k], jo[k])) {
      toco = true;
      if (!ver) { if (has(jo, k)) jn[k] = jo[k]; else delete jn[k]; }
    }
  }
  if (!ver && toco) toco = false;
  if (lista === 'APIH_Proyectos') {
    const fsn = await ctx.fases(false);
    let ffn = jn.fasesFechas; const ffo = jo.fasesFechas;
    if (!nuevo && isObj(ffo) && !isObj(ffn)) { jn = merge(jn, { fasesFechas: ffo }); ffn = ffo; }
    let expl = isObj(ffn);
    if (expl) for (const f of fsn) if (!fechaFaseOk(ffn[f])) expl = false;
    if (expl && jdist(ffn, ffo)) {
      const vs = fsn.map(f => ffn[f]);
      jn = merge(jn, { inicioPlan: vs.map(v => v.ini).sort()[0], finPlan: vs.map(v => v.fin).sort().slice(-1)[0] });
    } else if (!jdist(ffn, ffo) && (tdist(T(jn, 'inicioPlan'), T(jo, 'inicioPlan')) || tdist(T(jn, 'finPlan'), T(jo, 'finPlan')))) {
      jn = setRangoPlan(jn, T(jn, 'inicioPlan') ?? '', T(jn, 'finPlan') ?? '', fsn);
    }
    if (typeof jn.avanceManual === 'number' && jdist(jn.avanceManual, jo.avanceManual)) {
      const cc = await avanceCalc(ctx, jn, id);
      if (rnd(jn.avanceManual) === cc) jn = merge(jn, { avanceManual: null });
    }
    jn = await avanceFila(ctx, jn, id, await ctx.hoy());
  }
  row.datos = 'p1.' + JSON.stringify(jn);
  row.area = await ctx.areaDe(lista, jn);
  /* apih_seq: los contadores de ids solo suben */
  if (lista === 'APIH_Config' && id === 'seq' && !nuevo) {
    const r: Obj = { ...jn };
    for (const k of Object.keys(jo)) {
      const antes = contador(jo[k]), ahora_ = contador(jn[k]);   // un valor basura guardado no se impone al nuevo
      if (antes !== null && ahora_ !== null) r[k] = Math.max(antes, ahora_);
      else if (!has(jn, k)) r[k] = jo[k];
    }
    row.datos = 'p1.' + JSON.stringify(r);
  }
  await uow.put(row, nuevo);
  if ((lista === 'APIH_Proyectos' || lista === 'APIH_Propuestas') && (nuevo || anterior!.area !== row.area)) await heredarArea(ctx, id, row.area);
  if (lista === 'APIH_Config') ctx.invalidarCfg();
  uow.audit({ email, accion: nuevo ? 'insert' : 'update', lista, id_registro: id, area: row.area, toco_montos: toco });
  if (!nuevo && anterior!.datos !== row.datos) await auditCamposDe(ctx, anterior!, row);
  if (lista === 'APIH_Hitos') await hitoDerivados(ctx, nuevo ? null : anterior, row);
  return { row, nuevo, anterior };
}

/** apih_hijos_area: lo que cuelga de la iniciativa sigue su alcance vigente (no cambia versión ni autor) */
const HIJAS = ['APIH_Hitos', 'APIH_Riesgos', 'APIH_Decisiones', 'APIH_Compromisos', 'APIH_Cambios', 'APIH_Documentos', 'APIH_Notas', 'APIH_Bitacora'];
async function heredarArea(ctx: Ctx, ini: string, area: string | null): Promise<void> {
  for (const l of HIJAS) for (const r of await ctx.uow.rowsDe1(l, ini)) {
    const j = jd(r);
    if (j && T(j, 'ini') === ini && r.area !== area) await ctx.uow.put({ ...r, area }, false);
  }
}

/** apih_aud_campos: qué claves cambiaron en la última edición */
async function auditCamposDe(ctx: Ctx, antes: Row, despues: Row): Promise<void> {
  const jo = jraw(antes), jn = jraw(despues);
  if (!isObj(jo) || !isObj(jn)) return;
  const ks = new Set<string>();
  for (const k of Object.keys(jn)) if (!has(jo, k) || !jeq(jo[k], jn[k])) ks.add(k);
  for (const k of Object.keys(jo)) if (!has(jn, k)) ks.add(k);
  ctx.uow.auditCampos(despues.lista, despues.id, [...ks].sort());
}

/** Elimina una fila (apih_aud_borrar + apih_hito_derivados) */
export async function borrarFila(ctx: Ctx, lista: string, id: string): Promise<boolean> {
  const r = await ctx.uow.row(lista, id);
  if (!r) return false;
  await ctx.exigirEscritura(lista, id);
  await ctx.uow.del(lista, id);
  if (lista === 'APIH_Config') ctx.invalidarCfg();
  ctx.uow.audit({ email: await ctx.email(), accion: 'delete', lista, id_registro: id, area: r.area });
  if (lista === 'APIH_Hitos') await hitoDerivados(ctx, r, null);
  return true;
}

/** apih_hito_derivados: el avance del proyecto sigue a sus hitos */
async function hitoDerivados(ctx: Ctx, antes: Row | null, despues: Row | null): Promise<void> {
  const ids = new Set<string>();
  for (const r of [despues, antes]) { const j = jd(r); if (j) { const p = T(j, 'ini'); if (p) ids.add(p); } }
  for (const pid of ids) {
    const r = await ctx.uow.row('APIH_Proyectos', pid);
    const j = jd(r);
    if (!r || !j) continue;
    const nj = await avanceFila(ctx, j, pid, await ctx.hoy());
    if (!jeq(nj, j)) {
      const prev = ctx.derivado; ctx.derivado = true;
      try { await escribirFila(ctx, 'APIH_Proyectos', pid, 'p1.' + JSON.stringify(nj)); } finally { ctx.derivado = prev; }
    }
  }
}

/* ===== utilidades para los comandos del servidor ===== */

/** apih_escribir_cmd: escribe como el servidor (sin política de filas) y deja el id dentro del contenido */
export async function escribirCmd(ctx: Ctx, lista: string, id: string, j: Obj): Promise<Row> {
  const prev = ctx.interno; ctx.interno = true;
  try { return (await escribirFila(ctx, lista, id, 'p1.' + JSON.stringify(merge(j, { id })))).row; } finally { ctx.interno = prev; }
}
/** Ejecuta fn con apih.interno = on */
export async function conInterno<T>(ctx: Ctx, fn: () => Promise<T>): Promise<T> {
  const prev = ctx.interno; ctx.interno = true;
  try { return await fn(); } finally { ctx.interno = prev; }
}

/** apih_bitacora / apih_bitacora_cmd */
export async function bitacora(ctx: Ctx, ini: string | null, tipo: string, texto: string, meta: string | null = null): Promise<void> {
  const per = await ctx.uow.perfil(await ctx.email());
  const n = ctx.uow.now();
  const p2 = (x: number, w = 2) => String(x).padStart(w, '0');
  const bid = 'BIT-' + p2(n.getUTCFullYear() % 100) + p2(n.getUTCMonth() + 1) + p2(n.getUTCDate()) + p2(n.getUTCHours()) + p2(n.getUTCMinutes()) + p2(n.getUTCSeconds()) + p2(n.getUTCMilliseconds(), 3) + p2(Math.floor(Math.random() * 1000), 3) + randomBytes(2).toString('hex').slice(0, 3);
  const j = { id: bid, ts: hoyChile(n) + 'T' + horaChile(n), tipo, ini: ini === '' ? null : ini, autor: (per?.nombre ?? null) ?? per?.email ?? (await ctx.email()), texto, meta };
  await conInterno(ctx, async () => { await escribirFila(ctx, 'APIH_Bitacora', bid, 'p1.' + JSON.stringify(j)); });
}

/** valor utilizable de un contador de ids: entero no negativo y lejos del límite de los enteros seguros; null si es basura */
export function contador(v: unknown): number | null {
  const n = typeof v === 'number' ? v : typeof v === 'string' && /^\d+$/.test(v) ? Number(v) : NaN;
  return Number.isSafeInteger(n) && n >= 0 && n <= 1e12 ? n : null;
}
const correlativo = (pre: string, n: number): string => pre + '-' + String(n).padStart(3, '0');
/** primer id desde n que no existe: una alta nunca cae sobre una fila */
async function libre(ctx: Ctx, lista: string, pre: string, n: number): Promise<number> {
  while (await ctx.uow.row(lista, correlativo(pre, n))) n++;
  return n;
}

/** apih_siguiente: id correlativo por prefijo (PRJ-001…) con contador persistente en Config/seq */
export async function siguiente(ctx: Ctx, prefijo: string, lista: string): Promise<string> {
  const re = new RegExp('^' + prefijo + '-([0-9]+)$');
  let mx = 0;
  for (const r of await ctx.uow.rows(lista)) { const m = re.exec(r.id); if (m) mx = Math.max(mx, contador(m[1]) ?? 0); }
  const seqRow = await ctx.uow.row('APIH_Config', 'seq'), cur = seqRow && seqRow.datos.charAt(3) === '{' ? jd(seqRow) : null;
  const n = await libre(ctx, lista, prefijo, Math.max(mx, contador(cur?.[prefijo]) ?? 0) + 1);
  await conInterno(ctx, () => escribirFila(ctx, 'APIH_Config', 'seq', 'p1.' + JSON.stringify(merge(jd(seqRow) ?? {}, { [prefijo]: n }))));
  return correlativo(prefijo, n);
}
/** apih_nuevo_id: calcula el próximo id sin reservar el contador */
export async function nuevoId(ctx: Ctx, lista: string, pre: string): Promise<string> {
  const n = contador(await ctx.uow.maxNum(lista, pre)) ?? 0;
  const s = contador(jd(await ctx.uow.row('APIH_Config', 'seq'))?.[pre]) ?? 0;
  return correlativo(pre, await libre(ctx, lista, pre, Math.max(n, s) + 1));
}
export { deny };

/** apih_escribir: escritura del servidor que NO fuerza el modo interno (las reglas de campos y montos siguen aplicando según la sesión) */
export async function escribirPlano(ctx: Ctx, lista: string, id: string, j: Obj): Promise<Row> {
  return (await escribirFila(ctx, lista, id, 'p1.' + JSON.stringify(merge(j, { id })))).row;
}

/** delete del servidor (interno): borra la fila con auditoría; `audita` solo informa si existía */
export async function borrarFilaCmd(ctx: Ctx, lista: string, id: string, _enInterno = true): Promise<boolean> {
  const prev = ctx.interno; ctx.interno = true;
  try { return await borrarFila(ctx, lista, id); } finally { ctx.interno = prev; }
}
