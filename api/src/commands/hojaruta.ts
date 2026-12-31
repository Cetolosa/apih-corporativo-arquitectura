/* Hoja de ruta de iniciativas prioritarias (apih_hoja_ruta_guardar): única vía que cambia «prioritaria», «atencion» y «ruta».
   Equivale a la migración 20261223000100_hoja_de_ruta del prototipo. */
import { T, deny, err, has, isArr, isObj, jeq, noExiste, type Obj } from '../lib/j.js';
import { Ctx, jd } from '../domain/ctx.js';
import { bitacora, escribirCmd } from '../domain/pipeline.js';
import { filtroGlobal } from './contadores.js';
import { alcance, inisDe } from './listas.js';
import { cmdEscritura, cmdLectura } from './tipos.js';
import { exigirSinCambios } from '../domain/concurrencia.js';

const ATENCION_DEF = [{ n: 'Urgencia actual', c: '#FCE4E8' }, { n: 'En seguimiento prioritario', c: '#FFE9B0' }];
export async function atenciones(ctx: Ctx): Promise<Obj[]> {
  const v = (await ctx.cfg()).atencion;
  return isArr(v) && v.length > 0 ? v : ATENCION_DEF;
}
const TEXTOS = ['nombre', 'desc', 'foco', 'avance', 'hito', 'riesgo'];
const MES = /^\d{4}-(0[1-9]|1[0-2])$/;
const largo = (s: string) => [...s].length;

/** Valida las columnas de la lámina; devuelve solo las conocidas */
function campos(p: any, origen: string): Obj {
  if (!isObj(p)) err(`«${origen}» debe ser un objeto`, origen);
  const out: Obj = {};
  for (const [k, v] of Object.entries(p as Obj)) {
    if (TEXTOS.includes(k)) {
      if (typeof v !== 'string') err(`«${k}» debe ser texto`, k);
      if (largo(v as string) > 300) err(`«${k}» admite hasta 300 caracteres`, k);
      out[k] = (v as string).trim();
    } else if (k === 'barras') {
      if (!isArr(v) || (v as any[]).length > 6) err('la línea de tiempo admite hasta 6 tramos', k);
      out[k] = (v as any[]).map(b => {
        const t = isObj(b) && typeof b.t === 'string' ? b.t : '';
        if (t.trim() === '' || largo(t) > 80) err('cada tramo necesita un texto de hasta 80 caracteres', k);
        if (!MES.test(String(b.de ?? '')) || !MES.test(String(b.a ?? '')) || String(b.a) < String(b.de)) err('cada tramo necesita meses «de» y «a» (AAAA-MM), en orden', k);
        if (!['actual', 'siguiente', 'inicio', 'diseno', 'hito'].includes(String(b.e ?? ''))) err('el tipo de tramo es actual, siguiente, inicio, diseno o hito', k);
        return { t: t.trim(), de: b.de, a: b.a, e: b.e };
      });
    }
  }
  return out;
}

/* Edición concurrente: solo lo que la persona escribe o elige. El texto generado ya respeta lo editado a mano. */
function sinCambiosHoja(i: Obj, p: Obj, antes: Obj): void {
  if (has(p, 'prioritaria') && has(antes, 'prioritaria')) exigirSinCambios(!!i.prioritaria, !!antes.prioritaria, !!p.prioritaria, 'prioritaria');
  if (has(p, 'atencion') && has(antes, 'atencion')) exigirSinCambios(i.atencion, antes.atencion, p.atencion, 'atencion');
  const ru: Obj = isObj(i.ruta) ? i.ruta : {}, fin: Obj = ru.fin ?? {}, gen: Obj = ru.gen ?? {};
  // texto generado: no reemplaza uno más nuevo que el que se veía
  if (isObj(antes.gen) && has(p, 'generado')) for (const [k, v] of Object.entries(campos(p.generado, 'generado'))) if (has(antes.gen as Obj, k)) exigirSinCambios(gen[k], (antes.gen as Obj)[k], v, k);
  if (!isObj(antes.final)) return;
  const previo = antes.final as Obj;
  const nuevos: Obj = has(p, 'final') ? campos(p.final, 'final') : {};
  if (isArr(p.usar)) for (const k of p.usar.map(String)) if (has(gen, k)) nuevos[k] = gen[k];
  for (const k of Object.keys(nuevos)) if (has(previo, k)) exigirSinCambios(fin[k], previo[k], nuevos[k], k);
}

export async function hojaRutaGuardar(ctx: Ctx, pId: string, p: any, antes?: Obj): Promise<Obj> {
  if ((await ctx.rol()) === null) deny('sin perfil');
  const r = await ctx.ini(pId);
  if (!r) noExiste(`la iniciativa ${pId} no existe`);
  if (!(await ctx.editaArea(r!.area))) deny('sin permiso sobre el área de la iniciativa');
  if (!isObj(p)) err('no hay datos que guardar', 'p_datos');
  let i: Obj = { ...(jd(r!) ?? {}) };
  if ((has(p, 'prioritaria') || has(p, 'atencion')) && (await ctx.rol()) !== 'admin') deny('solo el rol Administra cambia la prioridad y el nivel de atención');
  const marca: string[] = [];
  if (antes) sinCambiosHoja(i, p, antes);
  if (has(p, 'prioritaria')) {
    if (typeof p.prioritaria !== 'boolean') err('«prioritaria» es sí o no', 'prioritaria');
    if (!!i.prioritaria !== p.prioritaria) marca.push(p.prioritaria ? 'marcada como prioritaria' : 'ya no es prioritaria');
    i.prioritaria = p.prioritaria;
  }
  if (has(p, 'atencion')) {
    const at = String(p.atencion ?? '');
    if (at !== '' && !(await atenciones(ctx)).some(x => x?.n === at)) err('nivel de atención no válido', 'atencion');
    if ((T(i, 'atencion') ?? '') !== at) marca.push('nivel de atención: ' + (at || 'sin nivel'));
    i.atencion = at;
  }
  const ru: Obj = isObj(i.ruta) ? { ...i.ruta } : {};
  const gen: Obj = { ...(ru.gen ?? {}) }, fin: Obj = { ...(ru.fin ?? {}) };
  let nuevo: string[] = isArr(ru.nuevo) ? ru.nuevo.map(String) : [];
  const sin = (k: string) => { nuevo = nuevo.filter(x => x !== k); };
  if (has(p, 'generado')) {
    const g = campos(p.generado, 'generado');
    if (!Object.keys(g).length) err('el texto generado no trae ninguna columna', 'generado');
    for (const [k, v] of Object.entries(g)) {
      if (!has(fin, k) || jeq(fin[k], gen[k]) || jeq(fin[k], v)) { fin[k] = v; sin(k); }
      else if (!jeq(gen[k], v)) { sin(k); nuevo.push(k); }
    }
    Object.assign(gen, g);
    ru.genFecha = await ctx.hoy();
  }
  if (has(p, 'final')) for (const [k, v] of Object.entries(campos(p.final, 'final'))) { fin[k] = v; sin(k); }
  if (isArr(p.usar)) for (const k of p.usar.map(String)) if (has(gen, k)) { fin[k] = gen[k]; sin(k); }
  if (['generado', 'final', 'usar'].some(k => has(p, k))) i.ruta = { ...ru, gen, fin, nuevo };
  await escribirCmd(ctx, r!.lista, r!.id, i);
  if (marca.length) await bitacora(ctx, r!.id, 'Cambio', 'Hoja de ruta: ' + marca.join('; '));
  return { id: r!.id, nuevo };
}

export const TOPE_PRIORITARIAS = 200;

/** Códigos de las prioritarias vigentes que la persona ve, por nivel de atención. Azure SQL las toma del resumen. */
export async function pantallaHojaRuta(ctx: Ctx, a: Obj, referencia = false): Promise<Obj> {
  if ((await ctx.rol()) === null) return { ids: [], total: 0 };
  const f: Obj = isObj(a.p_filtros) ? a.p_filtros : {};
  const s = (k: string): string => (typeof f[k] === 'string' ? (f[k] as string) : '');
  const area = s('area') === 'Todas' ? '' : s('area'), persona = s('persona');
  const orden = (await atenciones(ctx)).map(x => String(x?.n ?? ''));
  const suyas = persona ? inisDe(f) : null;   // con persona, la pantalla envía las iniciativas en que participa
  const indexada = referencia || (persona && !suyas) ? undefined : ctx.uow.backend.hojaRuta?.bind(ctx.uow.backend);
  if (indexada) { const r = await indexada({ ...(await alcance(ctx)), area, atenciones: orden, tope: TOPE_PRIORITARIAS, inis: suyas }); if (r) return r; }
  const g = await filtroGlobal(ctx, area, persona, suyas);
  const nivel = (j: Obj): number => { const k = orden.indexOf(T(j, 'atencion') ?? ''); return k < 0 ? 99 : k; };
  const l = [...g.inis].filter(([id, i]) => i.j.prioritaria === true && !['Stand By', 'Cancelado', 'Rechazada', 'Aprobada'].includes(T(i.j, 'estado') ?? '') && g.enFiltro(id))
    .sort((x, y) => nivel(x[1].j) - nivel(y[1].j) || (x[0] < y[0] ? -1 : 1));
  return { ids: l.slice(0, TOPE_PRIORITARIAS).map(x => x[0]), total: l.length };
}

export const hojaruta = {
  apih_pantalla_hojaruta: cmdLectura((ctx, a) => pantallaHojaRuta(ctx, a)),
  apih_hoja_ruta_guardar: cmdEscritura((ctx, a) => hojaRutaGuardar(ctx, a.p_id, a.p_datos, isObj(a.p_antes) ? a.p_antes : undefined)),
};
