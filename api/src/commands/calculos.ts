/* Cálculos del portafolio: apih_calculos_base, apih_estado_hito, apih_puntaje, apih_nivel_riesgo, apih_resumen, apih_capacidad, apih_personas_dir, apih_mision. */
import { T, arr, num, rnd, isArr, isObj, vacio, type Obj } from '../lib/j.js';
import { dia, iso, fechaDe, rel } from '../lib/fecha.js';
import { Ctx } from '../domain/ctx.js';
import { capacidadDe } from '../domain/capacidad.js';
import { avanceCalc, ventanas } from '../domain/plan.js';
import { vis, en, noEn } from '../domain/lectura.js';
import { esPropuesta, referenciaAvance } from '../domain/resumen.js';
import { compuertas, compuertasAprobar, completitud } from './ciclo.js';

/** Fases operativas de un proyecto según la metodología: todas menos «Cierre». En SQL es la columna `cuenta_atraso` del resumen. */
export const fasesActivas = async (ctx: Ctx): Promise<string[]> => (await ctx.fases(false)).filter(f => f !== 'Cierre');
/** Fases de un proyecto en que la ejecución aún no parte: las anteriores a «Ejecución» (sin ella, la primera). Las usan secuencia y «pausar». */
export const fasesIniciales = async (ctx: Ctx): Promise<string[]> => { const f = await ctx.fases(false); return f.slice(0, Math.max(1, f.indexOf('Ejecución'))); };
/** días desde el último informe de avance (ver referenciaAvance; 999 = sin fecha alguna) */
export const diasSinActualizar = (j: Obj, hoy: string): number => dif(hoy, referenciaAvance(j)) ?? 999;
const dif = (a: string | null, b: string | null): number | null => (a === null || b === null ? null : dia(a) - dia(b));

/** apih_estado_hito */
export function estadoHito(h: Obj, hoy: string): Obj {
  const f = fechaDe(h, 'fecha'), fr = fechaDe(h, 'fechaReal');
  if (T(h, 'completado') === 'true') {
    return fr !== null && f !== null && fr > f ? { k: 'late', t: 'Completado con retraso', c: '#F2A100' } : { k: 'done', t: 'Completado', c: '#107C10' };
  }
  if (f === null) return { k: 'ok', t: 'En plazo', c: '#0D446A' };
  if (f < hoy) return { k: 'over', t: `Vencido (${dia(hoy) - dia(f)} d)`, c: '#D13438' };
  if (dia(f) - dia(hoy) <= 7) return { k: 'soon', t: 'Vence ' + rel(f, hoy), c: '#F2A100' };
  return { k: 'ok', t: 'En plazo', c: '#0D446A' };
}

/** apih_nivel_riesgo */
export function nivelRiesgo(e: number, umbral: number): Obj {
  if (e >= umbral) return { n: 'Crítico', c: '#D13438' };
  if (e >= 10) return { n: 'Alto', c: '#CA5010' };
  if (e >= 5) return { n: 'Medio', c: '#F2A100' };
  return { n: 'Bajo', c: '#107C10' };
}

/** Avance esperado a hoy según las fechas del plan */
export function esperado(j: Obj, hoy: string): number {
  const ti = fechaDe(j, 'inicioPlan'), tf = fechaDe(j, 'finPlan');
  return ti === null || tf === null ? 0 : Math.max(0, Math.min(100, (dia(hoy) - dia(ti)) / Math.max(1, dia(tf) - dia(ti)) * 100));
}
/** Semáforo sugerido: puntos por desviación, hitos vencidos, riesgos críticos, avance y actualización */
export function semaforo(x: { ds: number; tol: number; hv: number; rc: number; atrasoAvance: number; enFases: boolean; sinUpdate: boolean }): { rag: string; why: string[] } {
  let p = 0; const why: string[] = [];
  if (x.ds > 30) { p += 2; why.push(`desviación de ${x.ds} d`); } else if (x.ds > x.tol) { p += 1; why.push(`desviación de ${x.ds} d`); }
  if (x.hv >= 2) { p += 2; why.push(`${x.hv} hitos vencidos`); } else if (x.hv === 1) { p += 1; why.push('1 hito vencido'); }
  if (x.rc > 0) { p += 2; why.push(`${x.rc} riesgo(s) crítico(s)`); }
  if (x.enFases && x.atrasoAvance > 25) { p += 1; why.push('avance bajo lo esperado'); }
  if (x.sinUpdate) { p += 1; why.push('sin actualización'); }
  return { rag: p >= 4 ? 'Rojo' : p >= 2 ? 'Ámbar' : 'Verde', why };
}

/** apih_puntaje: priorización 0..100 de una propuesta evaluada */
export function puntaje(j: Obj, roi: number | null, nLider: number, cap: number): number | null {
  const s = j.score;
  if (!isObj(s)) return 0;
  const g = (k: string): number | null => { const t = T(s, k); return t === null || t === '' || isNaN(Number(t)) ? null : Number(t); };
  const valor = g('valor'), estr = g('estrategia'), esf = g('esfuerzo'), rie = g('riesgo');
  if (valor === null || estr === null || esf === null || rie === null) return null;
  const roiS = roi === null ? 0 : Math.max(0, Math.min(1, roi / 200)) * 5;
  const lidS = (T(j, 'lider') ?? '') === '' ? 0 : Math.max(0, Math.min(1, 1 - nLider / Math.max(1, cap))) * 5;
  // pesos en porcentaje: la suma ponderada /5 equivale a (Σ peso·nota)/5·100/100
  return rnd((valor * 30 + estr * 25 + roiS * 15 + (6 - esf) * 15 + lidS * 10 + (6 - rie) * 5) / 5);
}

/** Fin proyectado y días de desviación contra el plan */
export function proyeccion(j: Obj, hs: Obj[], hoy: string, fases: string[], esProp = false): { fc: string | null; ds: number } {
  const estado = T(j, 'estado'), finPlan = fechaDe(j, 'finPlan'), fase = T(j, 'fase');
  const vivo = !en(estado, esProp ? ['Aprobada', 'Rechazada', 'Retirada'] : ['Finalizado', 'Cancelado']) && (estado ?? '') !== 'Stand By';
  const enFases = fase !== null && fases.includes(fase);
  let fc: string | null;
  if (estado === 'Finalizado') fc = fechaDe(j, 'finReal') ?? fechaDe(j, 'finEst') ?? finPlan;
  else {
    fc = vacio(j, 'finEst') ? null : fechaDe(j, 'finEst');
    fc = fc ?? finPlan;
    let ti: string | null = null;
    for (const h of hs) if (T(h, 'completado') !== 'true') { const f = fechaDe(h, 'fecha'); if (f !== null && (ti === null || f > ti)) ti = f; }
    if (ti !== null && enFases && (fc === null || ti > fc)) fc = ti;
    if (vivo && enFases && num(j, 'avance') < 100 && (fc === null || fc < hoy)) fc = hoy;
  }
  return { fc, ds: finPlan !== null && fc !== null ? Math.max(0, dia(fc) - dia(finPlan)) : 0 };
}

/** apih_calculos_base */
export async function calculosBase(ctx: Ctx, leer: typeof vis = vis): Promise<Obj> {
  const hoy = await ctx.hoy();
  const fases = await fasesActivas(ctx);
  const hit: Obj = {}, hitos: Record<string, Obj[]> = {}, ini: Obj = {}, rsk: Obj = {};
  const rH = await leer(ctx, 'APIH_Hitos');
  for (const r of rH) {
    hit[r.id] = estadoHito(r.j, hoy);
    (hitos[T(r.j, 'ini') ?? ''] ??= []).push(r.j);
  }
  const rR = await leer(ctx, 'APIH_Riesgos');
  for (const i of await leer(ctx, 'APIH_Proyectos', 'APIH_Propuestas')) {
    const j = i.j, esProp = T(j, 'tipo') === 'Propuesta' || i.lista === 'APIH_Propuestas';
    const estado = T(j, 'estado');
    const hecho = en(estado, esProp ? ['Aprobada', 'Rechazada', 'Retirada'] : ['Finalizado', 'Cancelado']);
    const vivo = !hecho && (estado ?? '') !== 'Stand By';
    const hs = hitos[i.id] ?? [];
    const tol = await ctx.umbral(j, 'tolDesv'), umb = await ctx.umbral(j, 'umbralCritico');
    const finPlan = fechaDe(j, 'finPlan'), fase = T(j, 'fase');
    const enFases = fase !== null && fases.includes(fase);
    const { fc, ds } = proyeccion(j, hs, hoy, fases, esProp);
    const esp = esperado(j, hoy);
    const dsu = diasSinActualizar(j, hoy);
    const hv = hs.filter(h => T(h, 'completado') !== 'true' && (fechaDe(h, 'fecha') ?? '9999') < hoy && fechaDe(h, 'fecha') !== null).length;
    let sumexp = 0, rc = 0;
    for (const x of rR) {
      if (T(x.j, 'ini') !== i.id) continue;
      if (T(x.j, 'estado') !== 'Cerrado') { const e = num(x.j, 'prob') * num(x.j, 'imp'); sumexp += e; if (e >= umb) rc++; }
    }
    const sinUpdate = vivo && enFases && dsu > (await ctx.umbral(j, 'diasSinUpdate')) * 2;
    const { rag, why } = semaforo({ ds, tol, hv, rc, atrasoAvance: esp - num(j, 'avance'), enFases, sinUpdate });
    const rj = T(j, 'rag'), pr = T(j, 'prioridad');
    const crit = (rj === 'Rojo' ? 40 : rj === 'Ámbar' ? 20 : 0) + Math.min(30, ds / 2) + sumexp / 2 + (pr === 'Alta' ? 12 : pr === 'Media' ? 6 : 0) + hv * 4;
    const ff = await ctx.fases(esProp), ix = fase === null ? -1 : ff.indexOf(fase);
    let sig: any;
    if (hecho) sig = [];
    else if (ix >= 0 && ix < ff.length - 1) sig = await compuertas(ctx, i.id, ff[ix + 1]);
    else if (esProp) sig = await compuertasAprobar(ctx, i.id);
    else sig = await compuertas(ctx, i.id, 'Cierre');
    const cc2 = esProp ? 0 : await avanceCalc(ctx, j, i.id);
    const m2 = !esProp && typeof j.avanceManual === 'number' ? Math.max(0, Math.min(100, Math.round(j.avanceManual))) : null;
    const ef2 = esProp ? num(j, 'avance') : estado === 'Finalizado' ? 100 : m2 ?? cc2;
    const pres = num(j, 'presupuesto');
    ini[i.id] = {
      sig, avance: ef2, avanceCalc: cc2, avanceManual: m2,
      fasesFechas: j.fasesFechas ?? null, inicioPlan: j.inicioPlan ?? null, finPlan: j.finPlan ?? null,
      ventanas: await ventanas(ctx, j, i.id, esProp), forecast: fc, desv: ds, atrasado: vivo && enFases && ds > tol, esperado: esp,
      roi: pres > 0 ? ((num(j, 'beneficio') - pres) / pres) * 100 : null,
      rag: { rag, why }, crit, dsu, hv, umbral: umb, tol, compl: completitud(j, hs.length > 0),
    };
  }
  const umbOrg = await ctx.cfgNum('umbralCritico');
  for (const r of rR) {
    const k = T(r.j, 'ini');
    const u = k !== null && ini[k] ? Number(ini[k].umbral) : umbOrg;
    const e = num(r.j, 'prob') * num(r.j, 'imp');
    rsk[r.id] = { expo: e, nivel: nivelRiesgo(e, u), critico: T(r.j, 'estado') !== 'Cerrado' && e >= u };
  }
  return { hoy, ini, hitos: hit, riesgos: rsk };
}

/** apih_resumen */
export async function resumen(ctx: Ctx, c: Obj): Promise<Obj> {
  const ontrack: Obj = {}, activas = await fasesActivas(ctx);
  for (const r of await vis(ctx, 'APIH_Proyectos')) {
    if (T(r.j, 'estado') === 'En curso' && en(T(r.j, 'fase'), activas) && (T(r.j, 'tipo') ?? '') !== 'Propuesta') ontrack[r.id] = (T(r.j, 'rag') ?? '') === 'Verde' && c.ini?.[r.id]?.atrasado !== true;
  }
  return {
    ontrack,
    tonos: [{ desde: 60, nivel: 'good', txt: 'avanza de forma sólida' }, { desde: 35, nivel: 'warn', txt: 'avanza con focos de atención' }, { desde: 0, nivel: 'bad', txt: 'requiere atención ejecutiva inmediata' }],
    ventanas: { hitosDias: 30, cierreDias: 45, proximosDias: 30 },
  };
}

const sumaMes = (s: string, n: number): string => { const d = new Date(s + 'T00:00:00Z'); d.setUTCMonth(d.getUTCMonth() + n); return d.toISOString().slice(0, 10); };

/** los 12 meses desde el actual */
export const mesesDesde = (hoy: string): { s: string; e: string }[] => { const m0 = hoy.slice(0, 8) + '01'; return Array.from({ length: 12 }, (_, k) => ({ s: sumaMes(m0, k), e: iso(dia(sumaMes(m0, k + 1)) - 1) })); };

/** capacidad, color de cada mes, holgura y alerta de una persona según sus proyectos activos por mes */
export function filaCapacidad(n: string, ns: number[], capp: Obj, capmax: number): Obj {
  const cap = capacidadDe(n, capp, capmax);
  const cls = ns.map(x => (x === 0 ? 'n' : x > cap ? 'r' : x >= cap * 0.8 ? 'y' : 'g')), prom3 = (ns[0] + ns[1] + ns[2]) / 3;
  return { n, cap, ns, cls, prom3, hold: Math.max(0, cap - prom3), over: { '3': ns.slice(0, 3).some(x => x > cap), '6': ns.slice(0, 6).some(x => x > cap), '12': ns.some(x => x > cap) } };
}

/** apih_capacidad */
export async function capacidad(ctx: Ctx, c: Obj): Promise<Obj> {
  const hoy = await ctx.hoy(), cfg = await ctx.cfg();
  const capmax = Math.max(1, Math.round(await ctx.cfgNum('capacidadMax')));
  const meses = mesesDesde(hoy);
  const capp = isObj(cfg.capPers) ? cfg.capPers : {};
  const porLider = new Map<string, { id: string; j: Obj }[]>();
  for (const r of await vis(ctx, 'APIH_Proyectos')) {
    const l = T(r.j, 'lider') ?? '';
    if (!noEn(T(r.j, 'estado'), ['Finalizado', 'Cancelado', 'Stand By']) || (T(r.j, 'tipo') ?? '') === 'Propuesta' || l === '') continue;
    if (!porLider.has(l)) porLider.set(l, []);
    porLider.get(l)!.push(r);
  }
  const gente: Obj[] = [];
  for (const lid of [...porLider.keys()].sort()) {
    const ps = porLider.get(lid)!.map(({ id, j }) => {
      const fc = c.ini?.[id]?.forecast ?? null;
      const s = fechaDe(j, 'inicioPlan') ?? fechaDe(j, 'inicioReal') ?? fechaDe(j, 'creada') ?? hoy;
      const a = fechaDe(j, 'finPlan');
      const e = a !== null && fc !== null ? (a > fc ? a : fc) : a ?? fc;
      return { id, s, e };
    });
    const ns = meses.map(m => ps.filter(p => p.s <= m.e && (p.e === null || p.e >= m.s)).length);
    gente.push({ ...filaCapacidad(lid, ns, capp, capmax), ps });
  }
  return { meses, gente };
}

const nombres = new Intl.Collator('en-US');
/** apih_personas_dir */
export async function personasDir(ctx: Ctx): Promise<Obj[]> {
  const hoy = await ctx.hoy();
  const reg = await vis(ctx, 'APIH_Proyectos', 'APIH_Propuestas', 'APIH_Hitos', 'APIH_Riesgos', 'APIH_Decisiones', 'APIH_Comites');
  const de = (l: string) => reg.filter(r => r.lista === l);
  const ini = [...de('APIH_Proyectos'), ...de('APIH_Propuestas')], sb = new Set(ini.filter(r => T(r.j, 'estado') === 'Stand By').map(r => r.id));
  const noSb = (v: string | null) => sb.size === 0 || (v !== null && !sb.has(v));
  const pn: { n: string; kind: string; ref: string; rol: string }[] = [];
  const esPro = (r: (typeof ini)[number]): boolean => esPropuesta(r.lista, r.j);
  for (const r of ini) {
    if (sb.has(r.id)) continue;
    const add = (txt: string | null, kind: string, rol: string) => { for (const n of (txt ?? '').split(/\s+-\s+|,/)) if (n.trim() !== '') pn.push({ n: n.trim(), kind, ref: r.id, rol }); };
    add(T(r.j, 'lider'), 'lider', esPro(r) ? 'Líder de propuesta' : 'Líder de proyecto');
    add(T(r.j, 'sponsor'), 'sponsor', 'Sponsor');
    add(T(r.j, 'negocio'), 'negocio', 'Negocio');
  }
  const vivo = new Set(ini.filter(r => !sb.has(r.id) && noEn(T(r.j, 'estado'), esPro(r) ? ['Aprobada', 'Rechazada', 'Retirada'] : ['Finalizado', 'Cancelado'])).map(r => r.id));
  interface Ev { n: string | null; rol: string | null; area: string | null; cargo: string | null; acceso: string | null; lidera: number; hitos: number; hatr: number; riesgos: number; decis: number; acc: number }
  const ev: Ev[] = [];
  const base = (n: string | null, o: Partial<Ev> = {}): Ev => ({ n, rol: null, area: null, cargo: null, acceso: null, lidera: 0, hitos: 0, hatr: 0, riesgos: 0, decis: 0, acc: 0, ...o });
  for (const p of await ctx.uow.perfiles()) {
    if (!p.activo) continue;
    const n = p.nombre && p.nombre !== '' ? p.nombre : p.email;
    const as = p.areas.length ? p.areas : [null];
    for (const a of as) ev.push(base(n, { area: a, cargo: p.cargo, acceso: p.app_rol }));
  }
  for (const x of pn) ev.push(base(x.n, { rol: x.rol, lidera: x.kind === 'lider' && x.rol === 'Líder de proyecto' && vivo.has(x.ref) ? 1 : 0 }));
  for (const x of pn) {
    const it = ini.find(r => r.id === x.ref)!, as = (T(it.j, 'area') ?? '').split(',');
    if (x.kind === 'lider') for (const a of as) ev.push(base(x.n, { area: a.trim() }));
    if (x.kind === 'sponsor') ev.push(base(x.n, { area: as[0].trim() }));
  }
  for (const r of de('APIH_Hitos')) {
    const h = r.j, resp = T(h, 'resp') ?? '';
    if (resp === '' || !noSb(T(h, 'ini'))) continue;
    const comp = T(h, 'completado') === 'true', f = T(h, 'fecha');
    ev.push(base(resp, { rol: 'Responsable de hito', hitos: comp ? 0 : 1, hatr: !comp && f !== null && f < hoy ? 1 : 0 }));
  }
  for (const r of de('APIH_Riesgos')) {
    const d = T(r.j, 'dueno') ?? '';
    if (d === '' || !noSb(T(r.j, 'ini'))) continue;
    ev.push(base(d, { rol: 'Dueño de riesgo', riesgos: (T(r.j, 'estado') ?? '') !== 'Cerrado' ? 1 : 0 }));
  }
  for (const r of de('APIH_Decisiones')) {
    const d = T(r.j, 'solicita') ?? '';
    if (d === '' || !noSb(T(r.j, 'ini'))) continue;
    ev.push(base(d, { rol: 'Solicita decisiones', decis: T(r.j, 'estado') === 'Pendiente' ? 1 : 0 }));
  }
  for (const r of de('APIH_Comites')) {
    for (const x of arr(r.j.participantes)) { const n = T(x, 'n') ?? ''; if (n !== '') ev.push(base(n, { rol: 'Comité', cargo: T(x, 'rol') })); }
    for (const a of [...arr(r.j.acciones), ...arr(r.j.compromisos)]) {
      const n = T(a, 'resp') ?? '';
      if (n !== '') ev.push(base(n, { acc: en(T(a, 'estado'), ['Abierta', 'Abierto']) ? 1 : 0 }));
    }
  }
  const g = new Map<string, Ev[]>();
  for (const e of ev) if (e.n !== null && e.n !== '') { if (!g.has(e.n)) g.set(e.n, []); g.get(e.n)!.push(e); }
  const mx = (xs: (string | null)[]): string | null => { const v = xs.filter((x): x is string => x !== null && x !== ''); return v.length ? v.reduce((a, b) => (a > b ? a : b)) : null; };
  return [...g.keys()].sort((a, b) => nombres.compare(a, b)).map(n => {
    const es = g.get(n)!, sum = (k: 'lidera' | 'hitos' | 'hatr' | 'riesgos' | 'decis' | 'acc') => es.reduce((s, e) => s + e[k], 0);
    const roles: Obj = {};
    for (const e of es) if (e.rol !== null) roles[e.rol] = (roles[e.rol] ?? 0) + 1;
    const areas = [...new Set(es.map(e => (e.area ?? '').trim()).filter(a => a !== ''))].sort();
    return {
      n, cargo: mx(es.filter(e => e.rol === null).map(e => e.cargo)) ?? mx(es.map(e => e.cargo)), acceso: mx(es.map(e => e.acceso)) ?? '',
      areas, roles, lidera: sum('lidera'), hitos: sum('hitos'), hitosAtr: sum('hatr'), riesgos: sum('riesgos'), decis: sum('decis'), acc: sum('acc'),
    };
  });
}

/** apih_mision: lo vencido por iniciativa */
export async function mision(ctx: Ctx, c: Obj): Promise<Obj> {
  const hoy = await ctx.hoy();
  const reg = await vis(ctx, 'APIH_Hitos', 'APIH_Riesgos', 'APIH_Compromisos');
  const hv: { ini: string | null; x: Obj; f: string }[] = [], cv: typeof hv = [], rv: typeof hv = [];
  for (const r of reg) {
    const j = r.j, ini = T(j, 'ini');
    if (r.lista === 'APIH_Hitos') {
      const f = T(j, 'fecha') ?? '';
      if (f !== '' && f < hoy && !(T(j, 'completado') === 'true' && (T(j, 'fechaReal') ?? '') <= hoy)) hv.push({ ini, x: { id: r.id, nombre: T(j, 'nombre'), fecha: T(j, 'fecha') }, f });
    } else if (r.lista === 'APIH_Compromisos') {
      const l = T(j, 'limite') ?? '';
      if (!['Cancelado', 'Cumplido'].includes(T(j, 'estado') ?? '') && l !== '' && l < hoy) cv.push({ ini, x: { id: r.id, texto: T(j, 'texto'), resp: T(j, 'resp'), limite: T(j, 'limite') }, f: l });
    } else {
      const fr = T(j, 'fRev') ?? '';
      const venc = fr !== '' && fr < hoy;
      if ((T(j, 'estado') ?? '') !== 'Cerrado' && (venc || (c.riesgos?.[r.id]?.critico === true && (T(j, 'mit') ?? '').trim() === '')))
        rv.push({ ini, x: { id: r.id, desc: T(j, 'desc'), fRev: T(j, 'fRev'), expo: c.riesgos?.[r.id]?.expo ?? null, por: venc ? 'rev' : 'crit' }, f: r.id });
    }
  }
  const ord = (a: typeof hv, k: string) => a.filter(x => x.ini === k).sort((p, q) => (p.f < q.f ? -1 : p.f > q.f ? 1 : String(p.x.id) < String(q.x.id) ? -1 : 1)).map(x => x.x);
  const out: Obj = {};
  for (const k of Object.keys(c.ini ?? {})) out[k] = { hit: ord(hv, k), cmp: ord(cv, k), rsk: ord(rv, k) };
  return out;
}
