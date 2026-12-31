/* Análisis del portafolio (docs/contrato-lectura.md): hasta 200 hallazgos, los más severos primero, con los conteos sobre todos.
 * En Azure SQL las reglas se evalúan sobre las tablas indexadas; los almacenes sin esas lecturas recorren las listas. */
import { T, isObj, num, vacio, type Obj } from '../lib/j.js';
import { dia, fechaDe } from '../lib/fecha.js';
import { Ctx } from '../domain/ctx.js';
import { calculosBase, esperado, fasesIniciales, semaforo } from './calculos.js';
import { filtroGlobal } from './contadores.js';
import { hallazgos, reglaDecisionEscalada, reglaDecisionVencida, reglaHitoVencido, reglasRiesgo, reglaAtraso, reglaLineaBase, reglaSinActualizar, reglaPausaVencida, reglaDependencia, reglaDependenciaCancelada, reglaSobrecarga, reglaSecuencia, reglaDesfase, reglaCandidata, reglaEstancada, reglaEsperaVencida, reglaIncompleta, reglaPausar, faltaPropuesta, NOMBRADOS } from './hallazgos.js';
import { CFG_DEF } from '../domain/ctx.js';
import { capacidadDe } from '../domain/capacidad.js';
import { alcance, inisDe, umbrales } from './listas.js';
import { tolerancias } from './listaPortafolio.js';
import { cmdLectura } from './tipos.js';

export const TOPE_HALLAZGOS = 200;
const GRUPOS: Record<string, string> = { PMO: 'pmo', Riesgos: 'riesgos', Roadmap: 'roadmap' };

/** Reglas de cada riesgo (sin las de dependencias) con lectura indexada: hallazgos por severidad y los primeros de cada una.
 *  `null` si el almacén no la ofrece. */
export async function hallazgosDeRiesgos(ctx: Ctx, area: string, inis: string[] | null = null): Promise<{ porSev: Record<string, number>; filas: Obj[] } | null> {
  const leer = ctx.uow.backend.hallazgosRiesgos?.bind(ctx.uow.backend);
  if (!leer) return null;
  const cfg = await ctx.cfg();
  if ((await ctx.rol()) === null || (isObj(cfg.reglas) && cfg.reglas.riesgos === false)) return { porSev: {}, filas: [] };
  const r = await leer({ ...(await alcance(ctx)), inis, ...(await umbrales(ctx)), area, tope: TOPE_HALLAZGOS });
  const filas = r.filas.flatMap(x => reglasRiesgo(x.id, { desc: x.desc, mit: x.mit, estado: x.estado, dueno: x.dueno, prob: x.prob, imp: x.imp }, x.ini || null, x.enM, x.prob * x.imp >= x.u, x.prob * x.imp));
  const sev = (s: number): Obj[] => filas.filter(x => x.sev === s).slice(0, TOPE_HALLAZGOS);
  return { porSev: r.porSev, filas: [...sev(3), ...sev(2)] };
}

/** Hitos vencidos y decisiones vencidas o escaladas, con lectura indexada. */
export async function hallazgosDeHitosYDecisiones(ctx: Ctx, area: string, inis: string[] | null = null): Promise<{ porSev: Record<string, number>; filas: Obj[] } | null> {
  const leer = ctx.uow.backend.hallazgosPmo?.bind(ctx.uow.backend);
  if (!leer) return null;
  const cfg = await ctx.cfg();
  if ((await ctx.rol()) === null || (isObj(cfg.reglas) && cfg.reglas.pmo === false)) return { porSev: {}, filas: [] };
  const hoy = await ctx.hoy(), esc = Math.round(await ctx.cfgNum('decEscalaDias'));
  const r = await leer({ ...(await alcance(ctx)), inis, area, hoy, escala: esc, tope: TOPE_HALLAZGOS });
  const atraso = (j: Obj): number => dia(hoy) - dia(fechaDe(j, 'limite')!);
  const hitos = r.hitos.filas.map(x => reglaHitoVencido(x.ini, x.titulo, x.docs.map(d => JSON.parse(d) as Obj), x.n, hoy));
  const vencidas = r.decisiones.filasVencidas.map(x => { const j = JSON.parse(x.doc) as Obj; return reglaDecisionVencida(x.id, j, atraso(j)); });
  const escaladas = r.decisiones.filasEscaladas.map(x => { const j = JSON.parse(x.doc) as Obj; return reglaDecisionEscalada(x.id, j, atraso(j), esc); });
  const porSev: Record<string, number> = {}, sumar = (s: string, n: number) => { if (n) porSev[s] = (porSev[s] ?? 0) + n; };
  for (const [s, n] of Object.entries(r.hitos.porSev)) sumar(s, n);
  sumar('3', r.decisiones.escaladas); sumar('2', r.decisiones.vencidas);
  const sev = (s: number): Obj[] => [...hitos, ...vencidas, ...escaladas].filter(x => x.sev === s).slice(0, TOPE_HALLAZGOS);
  return { porSev, filas: [...sev(3), ...sev(2)] };
}

/** Atraso, línea base, sin actualización y revisión de «Pausado» vencida, con lectura indexada. `null` si no está disponible. */
export async function hallazgosDeProyectos(ctx: Ctx, area: string, inis: string[] | null = null): Promise<{ porSev: Record<string, number>; filas: Obj[] } | null> {
  const leer = ctx.uow.backend.hallazgosProyectos?.bind(ctx.uow.backend);
  if (!leer) return null;
  const cfg = await ctx.cfg();
  if ((await ctx.rol()) === null || (isObj(cfg.reglas) && cfg.reglas.pmo === false)) return { porSev: {}, filas: [] };
  const hoy = await ctx.hoy();
  const r = await leer({ ...(await alcance(ctx)), inis, ...(await umbrales(ctx)), veMontos: await ctx.veMontos(), area, hoy, tope: TOPE_HALLAZGOS, tolerancia: await tolerancias(ctx), sinUpdate: await tolerancias(ctx, 'diasSinUpdate') });
  if (!r) return null;
  const filas: Obj[] = [];
  for (const x of r.filas) {
    const j = JSON.parse(x.doc) as Obj;
    if (x.orden === 0) {
      const thr = await ctx.umbral(j, 'diasSinUpdate'), esp = esperado(j, hoy);
      const sug = semaforo({ ds: x.desv, tol: await ctx.umbral(j, 'tolDesv'), hv: x.hv, rc: x.rc, atrasoAvance: esp - num(j, 'avance'), enFases: true, sinUpdate: x.du > thr * 2 }).rag;
      filas.push(reglaAtraso(x.ini, j, { desv: x.desv, avance: x.avance, esperado: esp, forecast: x.fc }, sug));
    } else if (x.orden === 1) filas.push(reglaLineaBase(x.ini, T(j, 'titulo'), x.spi, x.cpi, x.dfin));
    else if (x.orden === 2) filas.push(reglaSinActualizar(x.ini, j, x.du, await ctx.umbral(j, 'diasSinUpdate')));
    else filas.push(reglaPausaVencida(x.ini, j, fechaDe(j, 'estadoRev')!));
  }
  return { porSev: r.porSev, filas };
}

/** Dependencias críticas y reglas de roadmap, con lectura indexada. `null` si no está disponible. */
export async function hallazgosDeRoadmap(ctx: Ctx, area: string, inis: string[] | null = null): Promise<{ porSev: Record<string, number>; porSevDep: Record<string, number>; filas: Obj[] } | null> {
  const leer = ctx.uow.backend.hallazgosRoadmap?.bind(ctx.uow.backend);
  if (!leer) return null;
  const cfg = await ctx.cfg(), reglas: Obj = isObj(cfg.reglas) ? cfg.reglas : {};
  const capPers: Obj = isObj(cfg.capPers) ? cfg.capPers : {};
  const dependencias = reglas.riesgos !== false, roadmap = reglas.roadmap !== false;
  if ((await ctx.rol()) === null || (!dependencias && !roadmap)) return { porSev: {}, porSevDep: {}, filas: [] };
  const hoy = await ctx.hoy(), cap = Math.max(1, Math.round(await ctx.cfgNum('capacidadMax')));
  const dias = async (k: 'propDiasAmb' | 'propDiasRojo') => {   // 0 = el valor de fábrica
    const t = await tolerancias(ctx, k), v = (n: number) => n || CFG_DEF[k];
    return { org: v(t.org), lideres: Object.fromEntries(Object.entries(t.lideres).map(([l, n]) => [l, v(n)])) };
  };
  const amb = await dias('propDiasAmb'), rojo = await dias('propDiasRojo');
  const r = await leer({ ...(await alcance(ctx)), inis, ...(await umbrales(ctx)), veMontos: await ctx.veMontos(), area, hoy, iniciales: await fasesIniciales(ctx), tope: TOPE_HALLAZGOS, cap, dependencias, roadmap, tolerancia: await tolerancias(ctx), amb, rojo, capPers });
  if (!r) return null;
  const ve = await ctx.veMontos(), filas: Obj[] = [];
  for (const x of r.filas) {
    const j = x.doc === null ? {} : JSON.parse(x.doc) as Obj, k = x.clave;
    if (x.bloque === 0 && x.rc < 0) filas.push(reglaDependenciaCancelada(k, j, x.dep!, x.depTitulo));
    else if (x.bloque === 0) {
      const why = [x.rojo ? 'RAG Rojo' : '', x.atrasada ? `atrasada +${x.desv} d` : '', x.rc > 0 ? `${x.rc} riesgo(s) crítico(s)` : ''].filter(Boolean);
      filas.push(reglaDependencia(k, j, x.dep!, x.depTitulo, why, x.fc));
    } else if (x.bloque === 1) filas.push(reglaSobrecarga(k, x.inis, x.titulos, capacidadDe(k, capPers, cap), x.nl));
    else if (x.bloque === 2) filas.push(x.sub === 999999 ? reglaDesfase(k, j, x.finPlan!, x.fc!)! : reglaSecuencia(k, j, x.inicio!, x.depTitulo, x.fc!));
    else if (x.bloque === 3) filas.push(reglaCandidata(k, j, x.pt, x.nl, capacidadDe(T(j, 'lider'), capPers, cap)));
    else if (x.bloque === 5) filas.push(reglaPausar(k, T(j, 'titulo')));
    else if (x.sub === 0) filas.push(reglaEstancada(k, j, x.dias, await ctx.umbral(j, 'propDiasAmb') || CFG_DEF.propDiasAmb, await ctx.umbral(j, 'propDiasRojo') || CFG_DEF.propDiasRojo));
    else if (x.sub === 1) filas.push(reglaEsperaVencida(k, j, fechaDe(j, 'estadoRev')!));
    else filas.push(reglaIncompleta(k, j, faltaPropuesta(T(j, 'fase'), { sponsor: vacio(j, 'sponsor'), bc: vacio(j, 'bc'), costo: !ve || !(num(j, 'presupuesto') > 0), beneficio: !ve || !(num(j, 'beneficio') > 0) })));
  }
  return { porSev: r.porSev, porSevDep: r.porSevDep, filas };
}

/** Los hallazgos de las cuatro lecturas indexadas, mezclados en el orden de la referencia. `null` si alguna no está disponible. */
async function indexado(ctx: Ctx, area: string, grupo: string, sev: number, inis: string[] | null): Promise<Obj | null> {
  // las cuatro a la vez, cada una en su conexión (en fila dentro de una transacción); perfil y configuración se leen antes
  await ctx.rol(); await ctx.cfg();
  const lecturas = [() => hallazgosDeProyectos(ctx, area, inis), () => hallazgosDeHitosYDecisiones(ctx, area, inis), () => hallazgosDeRiesgos(ctx, area, inis), () => hallazgosDeRoadmap(ctx, area, inis)] as const;
  const [proyectos, hitos, riesgos, ruta] = ctx.uow.backend.enTransaccion?.()
    ? [await lecturas[0](), await lecturas[1](), await lecturas[2](), await lecturas[3]()]
    : await Promise.all([lecturas[0](), lecturas[1](), lecturas[2](), lecturas[3]()]);
  if (!proyectos || !hitos || !riesgos || !ruta) return null;
  // dentro de cada proyecto: atraso, línea base, sin actualización, pausa y sus hitos; después las decisiones
  const porIni = [...proyectos.filas, ...hitos.filas.filter(x => x.regla === 'Hito vencido')].sort((a, b) => ((a.ini as string) < (b.ini as string) ? -1 : (a.ini as string) > (b.ini as string) ? 1 : 0));
  const todas = [...porIni, ...hitos.filas.filter(x => x.regla !== 'Hito vencido'), ...riesgos.filas, ...ruta.filas];
  const porSev: Record<string, number> = {}, porGrupo: Record<string, number> = {};
  let n = 0, total = 0;
  const contar = (g: string, s: string, k: number): void => {
    if (!k) return;
    porSev[s] = (porSev[s] ?? 0) + k; porGrupo[g] = (porGrupo[g] ?? 0) + k; total += k;
    if ((!sev || Number(s) === sev) && (!grupo || g === grupo)) n += k;
  };
  for (const [s, k] of [...Object.entries(proyectos.porSev), ...Object.entries(hitos.porSev)]) contar('PMO', s, k);
  for (const [s, k] of Object.entries(riesgos.porSev)) contar('Riesgos', s, k);
  for (const [s, k] of Object.entries(ruta.porSev)) { const dep = ruta.porSevDep[s] ?? 0; contar('Riesgos', s, dep); contar('Roadmap', s, k - dep); }
  const filas = todas.filter(x => (!sev || x.sev === sev) && (!grupo || x.grupo === grupo)).sort((a, b) => (b.sev as number) - (a.sev as number))
    .slice(0, TOPE_HALLAZGOS).map((x, i) => ({ ...x, uid: 'F' + i }));
  return { filas, n, total, porSev, porGrupo };
}

export async function pantallaAnalisis(ctx: Ctx, a: Obj, referencia = false): Promise<Obj> {
  const nada = { filas: [], n: 0, total: 0, porSev: {}, porGrupo: {} };
  if ((await ctx.rol()) === null) return nada;
  const f: Obj = isObj(a.p_filtros) ? a.p_filtros : {};
  const s = (k: string): string => (typeof f[k] === 'string' ? (f[k] as string) : '');
  const area = s('area') === 'Todas' ? '' : s('area'), grupo = s('grupo'), sev = Number(f.sev) || 0;
  const suyas = s('persona') ? inisDe(f) : null;   // con persona, la pantalla envía las iniciativas en que participa
  if (!referencia && (!s('persona') || suyas)) {
    const r = await indexado(ctx, area, grupo, sev, suyas);
    if (r) return r;
  }
  const g = await filtroGlobal(ctx, area, s('persona'), suyas);
  const h = await hallazgos(ctx, await calculosBase(ctx)), cfg = await ctx.cfg(), reglas: Obj = isObj(cfg.reglas) ? cfg.reglas : {};
  const todos = (h.hallazgos as Obj[]).filter(x => reglas[GRUPOS[x.grupo as string] ?? ''] !== false
    && (!(x.inis as string[]).length || (x.inis as string[]).some(id => g.inis.has(id) && g.enFiltro(id))));
  const porSev: Obj = {}, porGrupo: Obj = {};
  for (const x of todos) { porSev[x.sev as number] = ((porSev[x.sev as number] as number) ?? 0) + 1; porGrupo[x.grupo as string] = ((porGrupo[x.grupo as string] as number) ?? 0) + 1; }
  const elegidos = todos.filter(x => (!sev || x.sev === sev) && (!grupo || x.grupo === grupo));
  // para el filtro ya se usaron todas sus iniciativas; a la pantalla van las nombradas
  return { filas: elegidos.slice(0, TOPE_HALLAZGOS).map(x => (x.regla === 'Sobrecarga de líder' ? { ...x, inis: (x.inis as string[]).slice(0, NOMBRADOS) } : x)), n: elegidos.length, total: todos.length, porSev, porGrupo };
}

export const analisis = {
  apih_pantalla_analisis: cmdLectura((ctx, a) => pantallaAnalisis(ctx, a)),
};
