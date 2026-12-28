/* Señales de cada iniciativa y «Mi trabajo»: apih_trabajo. Reemplaza las reglas que antes se calculaban en el navegador. */
import { T, arr, isArr, isObj, num, type Obj } from '../lib/j.js';
import { dia, fmtD, add } from '../lib/fecha.js';
import { Ctx } from '../domain/ctx.js';
import { vis, type Reg } from '../domain/lectura.js';
import { visibles } from '../domain/registros.js';
import type { Row } from '../store/types.js';
import { calculosBase } from './calculos.js';
import { cmdLectura } from './tipos.js';

const MAX_SENALES = 200;
const VENTANA_DIAS = 14;   // «Mi trabajo» muestra lo que vence en los próximos 14 días (y lo vencido)
const FASES_ACT = ['Planificación', 'Ejecución', 'Transición'];
const FINAL: Record<string, string[]> = { Propuesta: ['Aprobada', 'Rechazada', 'Retirada'], Proyecto: ['Finalizado', 'Cancelado'] };

/** `pedidas`: códigos cuyas señales se quieren (sin ella, las de todas). Con ella, y si el almacén sabe cuáles son las filas
 *  de la persona, solo se leen esas y las de los códigos pedidos; la salida es la misma que leyendo todo. */
export async function trabajo(ctx: Ctx, pedidas: string[] | null = null, referencia = false): Promise<Obj> {
  if ((await ctx.rol()) === null) return { senales: {}, trabajo: [] };
  const hoy = await ctx.hoy();
  const per = await ctx.uow.perfil(await ctx.email()), me = per ? ((per.nombre ?? '') !== '' ? per.nombre! : per.email) : '';
  const leer = (pedidas && !referencia ? await lectorDe(ctx, me, pedidas) : null) ?? vis;
  const calc = !pedidas || pedidas.length ? await calculosBase(ctx, leer) : { ini: {}, riesgos: {} };
  const inis = await leer(ctx, 'APIH_Proyectos', 'APIH_Propuestas'), ini: Record<string, Obj> = {};
  for (const r of inis) ini[r.id] = r.j;
  const esProp = (j: Obj) => T(j, 'tipo') === 'Propuesta';
  const sb = (id: string | null) => !!id && !!ini[id] && T(ini[id], 'estado') === 'Stand By';
  const vivo = (j: Obj) => !FINAL[esProp(j) ? 'Propuesta' : 'Proyecto'].includes(T(j, 'estado') ?? '') && T(j, 'estado') !== 'Stand By';
  const nombre = (id: string | null) => (id && ini[id] ? T(ini[id], 'titulo') ?? '—' : '—');
  const hitos = (await leer(ctx, 'APIH_Hitos')).map(r => r.j), riesgos = await leer(ctx, 'APIH_Riesgos');

  /* ---- señales por iniciativa: hitos y riesgos se agrupan una vez, no se recorren por cada una ---- */
  const porIni = <V>(filas: V[], iniDe: (v: V) => string | null) => {
    const m = new Map<string | null, V[]>();
    for (const v of filas) { const k = iniDe(v), g = m.get(k); if (g) g.push(v); else m.set(k, [v]); }
    return m;
  };
  const hitosDe = porIni(hitos, h => T(h, 'ini')), riesgosDe = porIni(riesgos, r => T(r.j, 'ini'));
  const senales: Record<string, Obj[]> = {};
  const quiere = pedidas && new Set(pedidas);
  for (const [id, j] of Object.entries(ini)) {
    if (quiere && !quiere.has(id)) continue;
    const out: Obj[] = [], ci = calc.ini?.[id] ?? {};
    const dv = Number(ci.desv ?? 0);
    if (dv > 0) out.push({ bad: true, t: 'Atrasado ' + dv + ' d.', d: 'Termina el ' + fmtD(ci.forecast) + '; el plan decía ' + fmtD(T(j, 'finPlan')) + '.' });
    const ven = (hitosDe.get(id) ?? []).filter(h => h.completado !== true && T(h, 'fecha') && T(h, 'fecha')! < hoy).sort((a, b) => (T(a, 'fecha')! < T(b, 'fecha')! ? -1 : 1));
    if (ven.length) out.push({ bad: true, t: ven.length + (ven.length === 1 ? ' hito vencido:' : ' hitos vencidos:'), d: ven.slice(0, 2).map(h => T(h, 'nombre') + ' (' + (dia(hoy) - dia(T(h, 'fecha')!)) + ' d)').join(', ') + (ven.length > 2 ? ' y ' + (ven.length - 2) + ' más.' : '.') });
    const rk = (riesgosDe.get(id) ?? []).filter(r => calc.riesgos?.[r.id]?.critico === true && (T(r.j, 'mit') ?? '').trim() === '');
    if (rk.length) out.push({ bad: true, t: rk.length + (rk.length === 1 ? ' riesgo crítico sin mitigación:' : ' riesgos críticos sin mitigación:'), d: String(T(rk[0].j, 'desc') || rk[0].id).slice(0, 60) + (rk.length > 1 ? ' y ' + (rk.length - 1) + ' más.' : '.') });
    const pres = num(j, 'presupuesto'), g = j.gastado, gas = g === null || g === undefined || g === '' ? null : Number(g);
    if (pres > 0 && gas !== null && isFinite(gas)) {
      const gp = Math.round(gas / pres * 100), av = Math.round(Number(ci.avance ?? j.avance) || 0);
      out.push({ bad: gp > av + 10, t: 'Gasto ' + gp + ' %', d: 'con ' + av + ' % de avance.' });
    }
    if (!out.some(x => x.bad)) out.unshift({ bad: false, t: 'Sin señales de alerta.', d: '' });
    senales[id] = out;
  }

  /* ---- Mi trabajo ---- */
  const L = (d: string) => dia(d) - dia(hoy), items: Obj[] = [];
  const dentro = (d: string | null) => !!d && L(d) <= VENTANA_DIAS;
  for (const h of hitos) {
    const id = T(h, 'ini'), j = id ? ini[id] : null;
    if (!j || esProp(j) || sb(id) || T(j, 'lider') !== me || T(h, 'completado') === 'true' || !vivo(j)) continue;
    const f = T(h, 'fecha'); if (f && dentro(f)) items.push({ k: 'hito', id: T(h, 'id'), t: T(h, 'nombre'), s: T(j, 'titulo'), when: f, over: L(f) < 0, ic: 'flag', ini: id, areaFiltro: true });
  }
  for (const r of riesgos) {
    const id = T(r.j, 'ini'); if (sb(id)) continue;
    const f = T(r.j, 'fRev');
    if (T(r.j, 'dueno') === me && T(r.j, 'estado') !== 'Cerrado' && f && dentro(f)) items.push({ k: 'risk', id: r.id, t: 'Revisar riesgo: ' + T(r.j, 'desc'), s: nombre(id), when: f, over: L(f) < 0, ic: 'shield', ini: id });
  }
  for (const r of await leer(ctx, 'APIH_Decisiones')) {
    const id = T(r.j, 'ini'); if (sb(id)) continue;
    const f = T(r.j, 'limite');
    if (T(r.j, 'estado') === 'Pendiente' && T(r.j, 'solicita') === me && f && dentro(f)) items.push({ k: 'dec', id: r.id, t: 'Decisión: ' + T(r.j, 'titulo'), s: id ? nombre(id) : '', when: f, over: L(f) < 0, ic: 'gavel', ini: id });
  }
  for (const r of await leer(ctx, 'APIH_Comites')) {
    for (const [col, tp] of [['acciones', 'Acción'], ['compromisos', 'Compromiso']] as const) for (const a of arr(r.j[col])) {
      if (!isObj(a)) continue; const f = T(a, 'limite'), id = T(a, 'ini');
      if (T(a, 'resp') === me && ['Abierta', 'Abierto'].includes(T(a, 'estado') ?? '') && f && dentro(f)) items.push({ k: 'acc', id: T(a, 'id'), t: tp + ': ' + T(a, 'texto'), s: id ? nombre(id) : T(r.j, 'nombre'), when: f, over: L(f) < 0, ic: 'check', ini: id });
    }
  }
  for (const r of await leer(ctx, 'APIH_Compromisos')) {
    const id = T(r.j, 'ini'); if (sb(id)) continue;
    const f = T(r.j, 'limite');
    if (T(r.j, 'resp') === me && T(r.j, 'estado') === 'Abierto' && f && dentro(f)) items.push({ k: 'acu', id: r.id, t: 'Compromiso: ' + T(r.j, 'texto'), s: id ? nombre(id) : (T(r.j, 'tema') ?? 'General'), when: f, over: L(f) < 0, ic: 'check', ini: id });
  }
  for (const [id, j] of Object.entries(ini)) {
    if (T(j, 'lider') !== me || !vivo(j) || !FASES_ACT.includes(T(j, 'fase') ?? '')) continue;
    const umb = await ctx.umbral(j, 'diasSinUpdate'), dsu = Number(calc.ini?.[id]?.dsu ?? 999);
    if (dsu > umb) items.push({ k: 'upd', id, t: 'Actualizar avance (hace ' + dsu + ' d)', s: T(j, 'titulo'), when: T(j, 'actualizada') ? add(T(j, 'actualizada')!.slice(0, 10), umb) : hoy, over: true, ic: 'refresh', ini: id, areaFiltro: true });
  }
  items.sort((a, b) => (String(a.when) < String(b.when) ? -1 : String(a.when) > String(b.when) ? 1 : 0));
  return { senales, trabajo: items };
}

/** Lee solo las filas de la persona y de las iniciativas pedidas; los permisos y montos ocultos los aplica `visibles`, como en `vis`.
 *  null si el almacén no puede decir cuáles son (o tiene resúmenes pendientes): se lee todo. */
async function lectorDe(ctx: Ctx, me: string, pedidas: string[]): Promise<typeof vis | null> {
  const c = await ctx.uow.backend.candidatosTrabajo?.(me);
  if (!c) return null;
  const listas: Record<string, Reg[]> = {};
  const cargar = async (l: string, filas: Row[]): Promise<Reg[]> => {
    const out: Reg[] = [];
    for (const f of await visibles(ctx, filas)) {
      let j: unknown; try { j = JSON.parse(f.datos.slice(3)); } catch { continue; }
      if (f.datos.slice(3, 4) === '{' && isObj(j)) out.push({ lista: l, id: f.id, j, area: f.area });
    }
    return out;
  };
  const porId = <V extends { id: string }>(v: V[]): V[] => [...new Map(v.map(r => [r.id, r])).values()].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  // una consulta a la vez: van dentro de la transacción de la solicitud
  const hijas = async (l: string, inis: string[]): Promise<Row[]> => { const out: Row[] = []; for (const i of inis) out.push(...await ctx.uow.rowsDe1(l, i)); return out; };
  listas.APIH_Riesgos = await cargar('APIH_Riesgos', porId([...await ctx.uow.porIds('APIH_Riesgos', c.riesgos), ...await hijas('APIH_Riesgos', pedidas)]));
  listas.APIH_Decisiones = await cargar('APIH_Decisiones', porId(await ctx.uow.porIds('APIH_Decisiones', c.decisiones)));
  listas.APIH_Compromisos = await cargar('APIH_Compromisos', porId(await ctx.uow.porIds('APIH_Compromisos', c.compromisos)));
  listas.APIH_Comites = await vis(ctx, 'APIH_Comites');
  listas.APIH_Hitos = await cargar('APIH_Hitos', porId(await hijas('APIH_Hitos', [...new Set([...c.inis, ...pedidas])])));
  const citadas = [...listas.APIH_Riesgos, ...listas.APIH_Decisiones, ...listas.APIH_Compromisos].map(r => T(r.j, 'ini'))
    .concat(listas.APIH_Comites.flatMap(r => [...arr(r.j.acciones), ...arr(r.j.compromisos)].map(a => (isObj(a) ? T(a, 'ini') : null))));
  const ids = [...new Set([...c.inis, ...pedidas, ...citadas.filter((v): v is string => !!v)])];
  for (const l of ['APIH_Proyectos', 'APIH_Propuestas']) listas[l] = await cargar(l, porId(await ctx.uow.porIds(l, ids)));
  return async (_ctx, ...ls) => porId(ls.flatMap(l => listas[l] ?? []));
}

export const trabajoCmd = {
  apih_trabajo: cmdLectura(async (ctx, a) => {
    const f: Obj = isObj(a.p_filtros) ? a.p_filtros : {};
    return trabajo(ctx, isArr(f.senales) ? [...new Set(f.senales.filter((v): v is string => typeof v === 'string' && v !== '' && v.length <= 100))].slice(0, MAX_SENALES) : null);
  }),
};
