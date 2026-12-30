/* Resumen ejecutivo (docs/contrato-lectura.md): las cifras y listas cortas con que la pantalla redacta el texto. La redacción queda en la pantalla. */
import { T, isArr, isObj, num, vacio, type Obj } from '../lib/j.js';
import { dia, fechaDe } from '../lib/fecha.js';
import { Ctx } from '../domain/ctx.js';
import { calculosBase, esperado, fasesActivas, semaforo } from './calculos.js';
import { filtroGlobal } from './contadores.js';
import { inicio } from './inicio.js';
import { alcance, inisDe, umbrales } from './listas.js';
import { tolerancias } from './listaPortafolio.js';
import type { DatosResumen } from '../store/types.js';
import { cmdLectura } from './tipos.js';

/** igual que el orden de la pantalla: sin valor al final y empates en el orden de llegada */
const orden = <X>(lista: X[], clave: (x: X) => string | number | null, dir = 1): X[] =>
  [...lista].sort((a, b) => { const x = clave(a), y = clave(b); return Number(x == null) - Number(y == null) || (x! > y! ? dir : x! < y! ? -dir : 0); });

const VENTANAS = { hitosDias: 30, cierreDias: 45, proximosDias: 30 };

/** Desde las tablas indexadas. `null` si el almacén no lo ofrece o faltan resúmenes. */
async function indexado(ctx: Ctx, area: string, hoy: string, inis: string[] | null): Promise<Obj | null> {
  const leer = ctx.uow.backend.inicio?.bind(ctx.uow.backend);
  if (!leer) return null;
  const r = await leer({ ...(await alcance(ctx)), area, hoy, veMontos: await ctx.veMontos(), ...(await umbrales(ctx)), tolerancia: await tolerancias(ctx), resumen: VENTANAS, inis }) as Obj | null;
  if (!r) return null;
  const k = r.kpis as Obj, m = r.montos as Obj, x = r.resumen as DatosResumen;
  const t = (j: Obj, c: string): string => T(j, c) ?? '';
  const foco: Obj[] = [];
  for (const f of x.foco) {
    const j = JSON.parse(f.doc) as Obj, dsu = vacio(j, 'actualizada') ? 999 : (fechaDe(j, 'actualizada') === null ? 0 : dia(hoy) - dia(fechaDe(j, 'actualizada')!));
    const { why } = semaforo({ ds: f.desv, tol: await ctx.umbral(j, 'tolDesv'), hv: f.hv, rc: f.rc, atrasoAvance: esperado(j, hoy) - num(j, 'avance'), enFases: true, sinUpdate: dsu > (await ctx.umbral(j, 'diasSinUpdate')) * 2 });
    foco.push({ titulo: t(j, 'titulo'), rag: t(j, 'rag'), avance: Number(j.avance) || 0, desv: f.desv, why });
  }
  return {
    kpis: { activos: k.activos, ontrack: k.ontrack, atrasados: k.atrasados, riesgosCrit: k.riesgosCrit, pipe: k.pipe, propAprob: k.propAprob },
    montos: { pres: m.pres, gas: m.gas, presPipe: m.presPipe, beneficio: m.beneficio },
    cerrados: x.cerrados, hitos: x.hitos, foco,
    riesgos: x.riesgos.map(q => ({ desc: q.desc, proyecto: q.proyecto ?? '—', expo: q.expo })),
    decisiones: { n: x.decisiones.n, primeras: x.decisiones.docs.map(d => { const j = JSON.parse(d) as Obj; return { tipo: t(j, 'tipo'), titulo: t(j, 'titulo'), limite: T(j, 'limite') }; }) },
    proximos: x.proximos,
  };
}

export async function resumenEjecutivo(ctx: Ctx, a: Obj, referencia = false): Promise<Obj> {
  if ((await ctx.rol()) === null) return {};
  const f: Obj = isObj(a.p_filtros) ? a.p_filtros : {};
  const s = (k: string): string => (typeof f[k] === 'string' ? (f[k] as string) : '');
  const area = s('area') === 'Todas' ? '' : s('area'), hoy = await ctx.hoy();
  const suyas = s('persona') ? inisDe(f) : null;   // con persona, la pantalla envía las iniciativas en que participa
  if (!referencia && (!s('persona') || suyas)) {
    const r = await indexado(ctx, area, hoy, suyas);
    if (r) return r;
  }
  const base = await inicio(ctx, a, referencia);
  const g = await filtroGlobal(ctx, area, s('persona'), suyas);
  const calc = await calculosBase(ctx), ci = calc.ini as Record<string, Obj>, cr = calc.riesgos as Record<string, Obj>;
  const V = VENTANAS;
  const t = (j: Obj, k: string): string => T(j, k) ?? '';
  const nombre = (ini: string): string => { const i = g.inis.get(ini); return i ? t(i.j, 'titulo') : '—'; };
  const L = [...g.inis].map(([id, i]) => ({ id, ...i })).filter(x => !x.prop && !g.sb(x.id) && g.enFiltro(x.id));
  const hace = (fecha: string | null): number | null => (fecha === null ? null : dia(hoy) - dia(fecha));
  const cerrados = L.filter(x => { const d = hace(fechaDe(x.j, 'finReal')); return t(x.j, 'estado') === 'Finalizado' && d !== null && d <= V.cierreDias; });
  const hitos = g.hitos.map(r => ({ ini: t(r.j, 'ini'), nombre: t(r.j, 'nombre'), hecho: T(r.j, 'completado') === 'true', fecha: fechaDe(r.j, 'fecha'), real: fechaDe(r.j, 'fechaReal') }))
    .filter(h => { const i = g.inis.get(h.ini); return !!i && !i.prop && !g.sb(h.ini) && g.enFiltro(h.ini); });
  const cancelada = (ini: string): boolean => T(g.inis.get(ini)!.j, 'estado') === 'Cancelado';
  const recientes = hitos.filter(h => { const d = hace(h.real); return h.hecho && !cancelada(h.ini) && d !== null && d <= V.hitosDias; });
  const proximos = orden(hitos.filter(h => { const d = hace(h.fecha); return !h.hecho && g.viva(h.ini) && h.fecha !== null && h.fecha >= hoy && d !== null && -d <= V.proximosDias; }), h => h.fecha);
  const activas = await fasesActivas(ctx);
  const foco = orden(L.filter(x => g.viva(x.id) && activas.includes(t(x.j, 'fase'))), x => -(Number(ci[x.id]?.crit) || 0)).slice(0, 4);
  const sana = (ini: string): boolean => !g.inis.has(ini) || (g.viva(ini) && g.enFiltro(ini));
  const criticos = g.riesgos.filter(r => cr[r.id]?.critico === true && !g.sb(t(r.j, 'ini')) && sana(t(r.j, 'ini')));
  const pendientes = orden(g.decisiones.filter(r => T(r.j, 'estado') === 'Pendiente' && !g.sb(t(r.j, 'ini'))), r => T(r.j, 'limite'));
  const k = base.kpis as Obj, m = base.montos as Obj;
  return {
    kpis: { activos: k.activos, ontrack: k.ontrack, atrasados: k.atrasados, riesgosCrit: k.riesgosCrit, pipe: k.pipe, propAprob: k.propAprob },
    montos: { pres: m.pres, gas: m.gas, presPipe: m.presPipe, beneficio: m.beneficio },
    cerrados: { n: cerrados.length, titulos: cerrados.slice(0, 10).map(x => t(x.j, 'titulo')) },
    hitos: { n: recientes.length, nombres: recientes.slice(0, 4).map(h => h.nombre) },
    foco: foco.map(x => { const why = (ci[x.id]?.rag as Obj | undefined)?.why; return { titulo: t(x.j, 'titulo'), rag: t(x.j, 'rag'), avance: Number(x.j.avance) || 0, desv: Number(ci[x.id]?.desv) || 0, why: isArr(why) ? why : [] }; }),
    riesgos: criticos.slice(0, 4).map(r => ({ desc: t(r.j, 'desc'), proyecto: nombre(t(r.j, 'ini')), expo: Number(cr[r.id]?.expo) || 0 })),
    decisiones: { n: pendientes.length, primeras: pendientes.slice(0, 6).map(r => ({ tipo: t(r.j, 'tipo'), titulo: t(r.j, 'titulo'), limite: T(r.j, 'limite') })) },
    proximos: proximos.slice(0, 6).map(h => ({ fecha: h.fecha, nombre: h.nombre, proyecto: nombre(h.ini) })),
  };
}

export const resumenEjecutivoCmd = { apih_pantalla_resumen: cmdLectura((ctx, a) => resumenEjecutivo(ctx, a)) };
