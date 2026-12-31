/* Metodología (fases): cuando Administra renombra, elimina o restablece una fase, el servidor mueve las iniciativas, subfases, notas y hitos que la usan.
   El orden y los nombres de las fases viven en la configuración (cfg.metodo); aquí solo se arrastran los registros. apih_fase_cascada. */
import { T, arr, deny, err, isArr, isObj, merge, norm, objOr, omit, type Obj } from '../lib/j.js';
import { Ctx, areas, jd } from '../domain/ctx.js';
import { bitacora, borrarFilaCmd, escribirFila, escribirPlano, conInterno } from '../domain/pipeline.js';
import { fechaFaseOk } from '../domain/plan.js';
import { cmdEscritura } from './tipos.js';

const INI = ['APIH_Proyectos', 'APIH_Propuestas'];
const BASE_PROP = ['Recepción', 'Evaluación', 'Caso de Negocio', 'Aprobación'], BASE_PRJ = ['Planificación', 'Ejecución', 'Transición', 'Cierre'];
const claveFase = (o: Obj | null | undefined, de: string, a: string): Obj | undefined => {
  if (!isObj(o) || !(de in o)) return undefined;
  const { [de]: v, ...resto } = o; return { ...resto, [a]: v };
};

const BASE = [...BASE_PROP, ...BASE_PRJ];

/** Todo lo que la iniciativa guarda bajo la fase `de` (subfases, nota, fechas) pasa a `a`; la ventana de `a` absorbe la de `de` */
function migrarFase(j: Obj, de: string, a: string): Obj {
  // dos subfases con el mismo nombre no pueden quedar en una fase: serían indistinguibles (identidad = iniciativa + fase + nombre)
  const enDestino = new Set(arr(j.subfases).filter(s => T(s, 'fase') === a).map(s => norm(T(s, 'nombre'))));
  const choca = arr(j.subfases).find(s => T(s, 'fase') === de && enDestino.has(norm(T(s, 'nombre'))));
  if (choca) err(`en «${T(j, 'titulo') || T(j, 'id')}» hay una subfase «${T(choca, 'nombre')}» en «${de}» y otra en «${a}»: renombra una antes de continuar`, 'fase');
  if (arr(j.subfases).some(s => isObj(s) && T(s, 'fase') === de)) j = merge(j, { subfases: arr(j.subfases).map(s => (isObj(s) && T(s, 'fase') === de ? merge(s, { fase: a }) : s)) });
  const fn = objOr(j.faseNota);
  if (de in fn) {
    const texto = [T(fn, a), T(fn, de)].filter(Boolean).join(' · ');
    if ([...texto].length > 500) err(`en «${T(j, 'titulo') || T(j, 'id')}» las notas de «${de}» y «${a}» juntas pasan de 500 caracteres: acórtalas antes de continuar`, 'fase');
    j = merge(j, { faseNota: merge(omit(fn, de), { [a]: texto }) });
  }
  const ff = objOr(j.fasesFechas);
  if (de in ff) {
    const x = ff[de], y = ff[a];
    const w = fechaFaseOk(x) && fechaFaseOk(y) ? { ini: x.ini < y.ini ? x.ini : y.ini, fin: x.fin > y.fin ? x.fin : y.fin } : (y ?? x);
    j = merge(j, { fasesFechas: merge(omit(ff, de), { [a]: w }) });
  }
  return j;
}

/** Fase base que absorbe a una personalizada al restablecer: la anterior en el calendario, si no la siguiente, si no `def` */
function destinoBase(j: Obj, de: string, def: string): string {
  const ff = objOr(j.fasesFechas), x = ff[de];
  if (!fechaFaseOk(x)) return def;
  const base = Object.keys(ff).filter(k => BASE.includes(k) && fechaFaseOk(ff[k]));
  const antes = base.filter(k => ff[k].fin < x.ini).sort((p, q) => (ff[p].fin < ff[q].fin ? 1 : -1));
  const despues = base.filter(k => ff[k].ini > x.fin).sort((p, q) => (ff[p].ini < ff[q].ini ? -1 : 1));
  return antes[0] ?? despues[0] ?? def;
}

/** La configuración se guarda en la misma operación que la migración: con la fase renombrada o sin la retirada */
async function ajustarMetodo(ctx: Ctx, accion: string, de: string, a: string | null): Promise<void> {
  const cfg = await ctx.cfg();
  if (!isObj(cfg.metodo)) return;
  const m: Obj = { ...cfg.metodo };
  let cambio = false;
  for (const [k, base] of [['fasesProp', BASE_PROP], ['fasesPrj', BASE_PRJ]] as const) {
    if (!isArr(m[k])) continue;
    const L: string[] = m[k].map((x: any) => String(x));
    if (accion === 'renombrar') {
      if (!L.includes(de)) continue;   // ya trae el nombre nuevo
      m[k] = L.map(f => (f === de ? a! : f)); cambio = true;
    } else if (accion === 'eliminar') {
      if (!L.includes(de)) continue;
      if (a === de || !L.includes(a!)) err(`la fase de destino «${a}» no existe en la metodología`, 'fase');
      m[k] = L.filter(f => f !== de); cambio = true;
    } else if (L.join('\u0000') !== base.join('\u0000')) { m[k] = [...base]; cambio = true; }
  }
  if (!cambio) return;
  if (accion === 'renombrar') {
    const otras = [...arr((cfg.metodo as Obj).fasesProp), ...arr((cfg.metodo as Obj).fasesPrj)].map(x => String(x)).filter(f => f !== de);
    if (otras.some(f => f.toLowerCase() === a!.toLowerCase())) err('ya existe una fase con ese nombre', 'fase');
  }
  const dePropuesta = new Set(arr((cfg.metodo as Obj).fasesProp).map(x => String(x)));
  const destino = (f: string | null, h: any) => (accion !== 'restablecer' ? (f === de ? merge(h, { fase: a! }) : h) : (f && !BASE.includes(f) ? merge(h, { fase: dePropuesta.has(f) ? 'Evaluación' : 'Ejecución' }) : h));
  if (isArr(m.tipos)) m.tipos = m.tipos.map((t: any) => (isObj(t) && isArr(t.hitos)
    ? merge(t, { hitos: t.hitos.map((h: any) => destino(T(h, 'fase'), h)) }) : t));
  if (isObj(m.faseDesc)) {
    m.faseDesc = accion === 'renombrar' ? claveFase(m.faseDesc, de, a!) ?? m.faseDesc
      : accion === 'eliminar' ? omit(m.faseDesc, de) : Object.fromEntries(Object.entries(m.faseDesc).filter(([k]) => BASE.includes(k)));
  }
  await guardarCfg(ctx, merge(cfg, { metodo: m }));
}

/** Tipo de iniciativa: las iniciativas lo referencian por nombre, así que renombrarlo las arrastra a todas en la misma operación */
async function renombrarTipo(ctx: Ctx, de: string, a: string): Promise<Obj> {
  const cfg = await ctx.cfg(), m: Obj = objOr(cfg.metodo), tipos = arr(m.tipos);
  if (tipos.some(t => T(t, 'nombre') !== de && String(T(t, 'nombre') ?? '').toLowerCase() === a.toLowerCase())) err('ya existe un tipo con ese nombre', 'nombre');
  let ini = 0;
  await conInterno(ctx, async () => {
    if (tipos.some(t => T(t, 'nombre') === de)) await guardarCfg(ctx, merge(cfg, { metodo: merge(m, { tipos: tipos.map(t => (T(t, 'nombre') === de ? merge(t, { nombre: a }) : t)) }) }));
    for (const lista of INI) for (const r of await ctx.uow.rows(lista)) {
      const j = jd(r);
      if (j && T(j, 'tipoIni') === de) { await escribirPlano(ctx, lista, r.id, merge(j, { tipoIni: a })); ini++; }
    }
    await bitacora(ctx, null, 'Cambio', `Metodología: tipo «${de}» → «${a}» (${ini} iniciativas)`);
  });
  return { iniciativas: ini, hitos: 0 };
}

async function guardarCfg(ctx: Ctx, cfg: Obj): Promise<void> {
  for (const r of await ctx.uow.rows('APIH_Config')) if (r.id.startsWith('cfg#')) await borrarFilaCmd(ctx, 'APIH_Config', r.id);
  await escribirFila(ctx, 'APIH_Config', 'cfg', 'p1.' + JSON.stringify(cfg));
}

/** Al guardar la configuración no se puede quitar de un catálogo algo que todavía está en uso (las referencias quedarían sueltas) */
export async function exigirCatalogosEnUso(ctx: Ctx, antes: Obj, ahora: Obj): Promise<void> {
  const nombres = (v: any): string[] => arr(v).map(x => String(isObj(x) ? T(x, 'n') ?? '' : x));
  const quitados = (x: any, y: any): string[] => (isArr(x) && isArr(y) ? nombres(x).filter(n => !nombres(y).includes(n)) : []);
  const am = objOr(antes.metodo), bm = objOr(ahora.metodo);
  const fases = (m: Obj) => (isArr(m.fasesProp) && isArr(m.fasesPrj) ? [...m.fasesProp, ...m.fasesPrj] : null);
  const q = {
    area: quitados(antes.areas, ahora.areas), categoria: quitados(antes.categorias, ahora.categorias), atencion: quitados(antes.atencion, ahora.atencion),
    cat: quitados(antes.hitoCats, ahora.hitoCats), fase: quitados(fases(am), fases(bm)),
  };
  if (!Object.values(q).some(l => l.length)) return;
  const inis: Obj[] = [], hitos: Obj[] = [];
  for (const lista of INI) for (const r of await ctx.uow.rows(lista)) { const j = jd(r); if (j) inis.push(j); }
  for (const r of await ctx.uow.rows('APIH_Hitos')) { const j = jd(r); if (j) hitos.push(j); }
  const exigir = (n: number, que: string, como: string, campo: string) => { if (n > 0) err(`no se puede quitar ${que}: la usan ${n} registro(s); ${como}`, campo); };
  // una iniciativa puede tener varias áreas («A,B») y los perfiles activos también las referencian
  if (q.area.length) {
    const perfiles = (await ctx.uow.perfiles()).filter(p => p.activo);
    for (const v of q.area) {
      const n = inis.filter(j => areas(T(j, 'area')).includes(v)).length, p = perfiles.filter(x => (x.areas ?? []).includes(v)).length;
      if (n + p > 0) err(`no se puede quitar el área «${v}»: la usan ${[n ? `${n} registro(s)` : '', p ? `${p} persona(s) con esa área asignada` : ''].filter(Boolean).join(' y ')}; cámbialos antes`, 'cfg.areas');
    }
  }
  for (const [k, que, campo] of [['categoria', 'la categoría', 'cfg.categorias'], ['atencion', 'el nivel de atención', 'cfg.atencion']] as const)
    for (const v of q[k]) exigir(inis.filter(j => T(j, k) === v).length, `${que} «${v}»`, 'cámbialos antes', campo);
  for (const v of q.cat) exigir(hitos.filter(h => T(h, 'cat') === v).length, `la categoría de hito «${v}»`, 'cámbialos antes', 'cfg.hitoCats');
  for (const v of q.fase) exigir(inis.filter(j => T(j, 'fase') === v || arr(j.subfases).some(s => T(s, 'fase') === v) || v in objOr(j.faseNota) || v in objOr(j.fasesFechas)).length + hitos.filter(h => T(h, 'fase') === v).length,
    `la fase «${v}»`, 'usa «Eliminar fase» en Metodología', 'fase');
}

export async function faseCascada(ctx: Ctx, accion: string, de: string, a: string | null): Promise<Obj> {
  if ((await ctx.rol()) !== 'admin') deny('solo Administra cambia la metodología');
  if (accion === 'renombrar_tipo') {
    if (de === '' || (a ?? '').trim() === '') err('indica el nombre actual y el nuevo', 'nombre');
    return renombrarTipo(ctx, de, a!.trim());
  }
  if (!['renombrar', 'eliminar', 'restablecer'].includes(accion)) err('acción inválida', 'accion');
  if (accion !== 'restablecer' && (de === '' || a === null || a === '')) err('indica la fase actual y la nueva', 'fase');
  let ini = 0, hit = 0;
  await conInterno(ctx, async () => {
    // primero la configuración: así cada escritura se valida contra las fases que van a quedar
    await ajustarMetodo(ctx, accion, de, a);
    const hitos: { id: string; j: Obj }[] = [];
    for (const r of await ctx.uow.rows('APIH_Hitos')) { const j = jd(r); if (j) hitos.push({ id: r.id, j }); }
    const destinos = new Map<string, Map<string, string>>();   // restablecer: iniciativa → fase personalizada → fase base
    for (const lista of INI) for (const r of await ctx.uow.rows(lista)) {
      let j = jd(r); if (!j) continue;
      const prop = lista === 'APIH_Propuestas' || T(j, 'tipo') === 'Propuesta';
      const antes = j;
      if (accion === 'renombrar') {
        if (T(j, 'fase') === de) j = merge(j, { fase: a! });
        if (arr(j.subfases).some(s => isObj(s) && T(s, 'fase') === de)) j = merge(j, { subfases: arr(j.subfases).map(s => (isObj(s) && T(s, 'fase') === de ? merge(s, { fase: a! }) : s)) });
        const fn = claveFase(j.faseNota, de, a!); if (fn) j = merge(j, { faseNota: fn });
        const ff = claveFase(j.fasesFechas, de, a!); if (ff) j = merge(j, { fasesFechas: ff });
      } else if (accion === 'eliminar') {
        if (T(j, 'fase') === de) err(`hay iniciativas en «${de}»: muévelas de fase antes de eliminarla`, 'fase');
        j = migrarFase(j, de, a!);
      } else {
        const keep = prop ? BASE_PROP : BASE_PRJ, def = prop ? 'Evaluación' : 'Ejecución', actual = T(j, 'fase');
        const usadas = [...arr(j.subfases).map(s => T(s, 'fase')), ...Object.keys(objOr(j.faseNota)), ...Object.keys(objOr(j.fasesFechas)), ...hitos.filter(h => T(h.j, 'ini') === r.id).map(h => T(h.j, 'fase'))]
          .filter((f): f is string => !!f && !BASE.includes(f));
        if (actual !== null && !keep.includes(actual)) usadas.push(actual);
        const mapa = new Map<string, string>(), ff0 = objOr(j.fasesFechas);
        for (const f of [...new Set(usadas)].sort((p, q) => String(T(ff0[p], 'ini') ?? '').localeCompare(String(T(ff0[q], 'ini') ?? '')))) {
          const d = destinoBase(j, f, def);
          mapa.set(f, d); j = migrarFase(j, f, d);
        }
        if (actual !== null && !keep.includes(actual)) j = merge(j, { fase: keep.includes(mapa.get(actual)!) ? mapa.get(actual)! : def });
        destinos.set(r.id, mapa);
      }
      if (j !== antes) { await escribirPlano(ctx, lista, r.id, j); ini++; }
    }
    for (const h of hitos) {
      const f = T(h.j, 'fase');
      let nueva: string | null = null;
      if (accion !== 'restablecer') { if (f === de) nueva = a!; }
      else if (f !== null && f !== '' && !BASE.includes(f)) nueva = destinos.get(T(h.j, 'ini') ?? '')?.get(f) ?? '';
      if (nueva !== null) { await escribirPlano(ctx, 'APIH_Hitos', h.id, merge(jd(await ctx.uow.row('APIH_Hitos', h.id))!, { fase: nueva })); hit++; }
    }
    if (ini + hit > 0) await bitacora(ctx, null, 'Cambio', `Metodología: ${accion}${de ? ' «' + de + '»' : ''}${a ? ' → «' + a + '»' : ''} (${ini} iniciativas, ${hit} hitos)`);
  });
  return { iniciativas: ini, hitos: hit };
}
export const metodologia = { apih_fase_cascada: cmdEscritura(async (ctx, a) => faseCascada(ctx, String(a.p_accion ?? ''), String(a.p_de ?? ''), a.p_a == null ? null : String(a.p_a))) };
