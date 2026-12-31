/* Inicio (docs/contrato-lectura.md): las cifras y listas cortas de la pantalla, calculadas en el servidor sobre lo que la persona ve.
 * Azure SQL lo resuelve desde el resumen por iniciativa; el cálculo sobre las listas es la referencia y atiende el filtro por persona. No incluye «Mi trabajo» (apih_trabajo) ni las alertas (apih_hallazgos). */
import { finanzasDe } from '../domain/finanzas.js';
import { T, isObj, type Obj } from '../lib/j.js';
import { Ctx } from '../domain/ctx.js';
import { CATALOGO, MONEDAS } from '../domain/resumen.js';
import { calculosBase, fasesActivas, resumen } from './calculos.js';
import { filtroGlobal } from './contadores.js';
import { alcance, inisDe, umbrales } from './listas.js';
import { tolerancias } from './listaPortafolio.js';
import { cmdLectura } from './tipos.js';

export const TOPE_SALUD = 200;

/** igual que el orden de la pantalla: sin valor al final y empates en el orden de llegada */
const orden = <X>(lista: X[], clave: (x: X) => string | number | null, dir = 1): X[] =>
  [...lista].sort((a, b) => { const x = clave(a), y = clave(b); return Number(x == null) - Number(y == null) || (x! > y! ? dir : x! < y! ? -dir : 0); });

export async function inicio(ctx: Ctx, a: Obj, referencia = false): Promise<Obj> {
  if ((await ctx.rol()) === null) return {};
  const f: Obj = isObj(a.p_filtros) ? a.p_filtros : {};
  const s = (k: string): string => (typeof f[k] === 'string' ? (f[k] as string) : '');
  const hoy = await ctx.hoy(), area = s('area') === 'Todas' ? '' : s('area');
  // con un almacén indexado se resuelve en la base. Con filtro por persona, la pantalla envía las iniciativas en que participa (p_filtros.inis)
  const suyas = s('persona') ? inisDe(f) : null;
  const indexada = referencia || (s('persona') && !suyas) ? undefined : ctx.uow.backend.inicio?.bind(ctx.uow.backend);
  if (indexada) {
    const r = await indexada({ ...(await alcance(ctx)), area, hoy, veMontos: await ctx.veMontos(), ...(await umbrales(ctx)), tolerancia: await tolerancias(ctx), inis: suyas });
    if (r) return r;
  }
  const g = await filtroGlobal(ctx, area, s('persona'), suyas);
  const calc = await calculosBase(ctx), ci = calc.ini as Record<string, Obj>, cr = calc.riesgos as Record<string, Obj>;
  const ontrack = (await resumen(ctx, calc)).ontrack as Record<string, boolean>;
  const todas = [...g.inis].map(([id, i]) => ({ id, ...i })).filter(x => !g.sb(x.id) && g.enFiltro(x.id));
  const L = todas.filter(x => !x.prop), P = todas.filter(x => x.prop);
  const live = L.filter(x => g.viva(x.id)), pl = P.filter(x => g.viva(x.id));
  const t = (x: { j: Obj }, k: string): string => T(x.j, k) ?? '';
  const activas = await fasesActivas(ctx);
  const act = L.filter(x => activas.includes(t(x, 'fase')) && t(x, 'estado') === 'En curso');
  const suma = (lista: typeof L, campo: string): Record<string, number> => lista.reduce<Record<string, number>>((m, x) => {
    const v = Number(T(x.j, campo)) || 0, mon = MONEDAS.includes(t(x, 'moneda')) ? t(x, 'moneda') : 'CLP';
    if (v) m[mon] = (m[mon] ?? 0) + v;
    return m;
  }, {});
  const ve = await ctx.veMontos();
  const contar = (lista: typeof L, campo: string): Record<string, number> => lista.reduce<Record<string, number>>((m, x) => { m[t(x, campo)] = (m[t(x, campo)] ?? 0) + 1; return m; }, {});
  const sana = (id: string): boolean => !g.inis.has(id) || (g.viva(id) && g.enFiltro(id));
  // H37: las tres cifras y la lista de riesgos comparten alcance: filtro de pantalla y sin cancelados ni finalizados
  const riesgos = g.riesgos.map(r => ({ id: r.id, ini: T(r.j, 'ini') ?? '', abierto: T(r.j, 'estado') !== 'Cerrado', expo: Number(cr[r.id]?.expo) || 0, critico: cr[r.id]?.critico === true })).filter(r => !g.sb(r.ini));
  const criticos = riesgos.filter(r => r.critico && sana(r.ini));
  const abiertos = riesgos.filter(r => r.abierto && sana(r.ini));
  const top = orden(abiertos, r => -r.expo).slice(0, 6);
  const hs = orden(g.hitos.map(r => ({ id: r.id, ini: T(r.j, 'ini') ?? '', fecha: T(r.j, 'fecha'), hecho: T(r.j, 'completado') === 'true' }))
    .filter(h => { const i = g.inis.get(h.ini); return !h.hecho && !!i && !i.prop && g.viva(h.ini) && g.enFiltro(h.ini); }), h => h.fecha);
  const decs = g.decisiones.filter(r => T(r.j, 'estado') === 'Pendiente' && !g.sb(T(r.j, 'ini') ?? ''));
  const crit = (id: string): number => Number(ci[id]?.crit) || 0;
  const anio = hoy.slice(0, 4);
  const trimestres = [1, 2, 3, 4].map(q => {
    const items = orden(live.filter(x => { const fc = String(ci[x.id]?.forecast ?? ''); return fc.slice(0, 4) === anio && Math.floor((Number(fc.slice(5, 7)) - 1) / 3) + 1 === q; }), x => -crit(x.id));
    return { q, n: items.length, primeros: items.slice(0, 2).map(x => x.id) };
  });
  const rojoPrimero = (x: (typeof L)[number]): number => ['Rojo', 'Ámbar', 'Verde'].indexOf(t(x, 'rag'));
  const mosaico = [...live].sort((a, b) => (rojoPrimero(a) < 0 ? 3 : rojoPrimero(a)) - (rojoPrimero(b) < 0 ? 3 : rojoPrimero(b)) || (Number(ci[b.id]?.desv) || 0) - (Number(ci[a.id]?.desv) || 0));
  return {
    kpis: {
      total: L.length, activos: act.length, atrasados: live.filter(x => ci[x.id]?.atrasado === true).length, riesgosCrit: criticos.length,
      ontrack: act.filter(x => ontrack[x.id]).length, live: live.length, pipe: pl.length, propAprob: pl.filter(x => t(x, 'fase') === 'Aprobación' && t(x, 'estado') === 'Vigente').length,
      cerradas: L.filter(x => t(x, 'estado') === 'Finalizado').length
    },
    montos: { fin: ve ? finanzasDe(L.filter(x => t(x, 'estado') !== 'Cancelado').map(x => x.j)) : {}, finPipe: ve ? finanzasDe(pl.map(x => x.j)) : {},
      pres: suma(L.filter(x => t(x, 'estado') !== 'Cancelado'), 'presupuesto'), gas: suma(L.filter(x => t(x, 'estado') !== 'Cancelado'), 'gastado'),
      presPipe: suma(pl, 'presupuesto'), valorPipe: suma(pl, 'beneficio'),
      beneficio: suma(L.filter(x => t(x, 'estado') !== 'Cancelado'), 'beneficio') },   // H49: mismo conjunto que `pres`, para que el ROI cuadre
    fases: { proyectos: contar(live, 'fase'), propuestas: contar(pl, 'fase'), activos: contar(act, 'fase') },
    estados: { proyectos: contar(L, 'estado'), propuestas: contar(P, 'estado') },
    rag: Object.fromEntries(CATALOGO.rag.map(r => [r, live.filter(x => t(x, 'rag') === r).length])),
    riesgos: { abiertos: abiertos.length, top: top.map(r => r.id) },
    criticos: orden(live.filter(x => activas.includes(t(x, 'fase')) || t(x, 'fase') === 'Cierre'), x => -crit(x.id)).slice(0, 6).map(x => x.id),
    hitos: { vencidos: hs.filter(h => (h.fecha ?? '') < hoy).length, proximos: hs.filter(h => h.fecha != null && h.fecha >= hoy).slice(0, 6).map(h => h.id) },
    decisiones: { pendientes: decs.length, primeras: orden(decs, r => T(r.j, 'limite') || null).slice(0, 5).map(r => r.id) },
    trimestres,
    salud: { total: live.length, ids: mosaico.slice(0, TOPE_SALUD).map(x => x.id) }
  };
}

export const inicioCmd = { apih_inicio: cmdLectura((ctx, a) => inicio(ctx, a)) };
