/* Ajustes, importancia y pendientes personales (J1): el servidor valida y calcula; la SPA solo presenta.
   apih_guardar_ajuste (única vía de escritura de APIH_Config), apih_ajustar_paso, apih_guardar_tarea, apih_tarea_estado.
   Equivalen a las funciones del mismo nombre del prototipo (migración 20261029000200_residuos_j1). */
import { exigirCatalogosEnUso } from './metodologia.js';
import { ApihError, T, arr, err, deny, isObj, type Obj } from '../lib/j.js';
import { dia, fechaValida } from '../lib/fecha.js';
import { Ctx, jd } from '../domain/ctx.js';
import { borrarFilaCmd, contador, conInterno, escribirFila } from '../domain/pipeline.js';
import { cmdEscritura } from './tipos.js';
import { canon, conflicto } from '../domain/concurrencia.js';

const FECHA = /^\d{4}-\d{2}-\d{2}/;
/** apih_imp_base: urgencia (0 hoy, 1 semana, 2 próximo) + cercanía de la fecha + criticidad */
export function impBase(u: number, f: string | null | undefined, tipo: string, hoy: string): number {
  const d = f && FECHA.test(f) ? dia(hoy) - dia(f.slice(0, 10)) : 0;
  return [75, 50, 25][Math.min(Math.max(u, 0), 2)] + (d > 0 ? 8 + Math.min(7, d) : Math.max(0, 7 + d)) + (/cr[ií]tico|vencido/i.test(tipo) ? 10 : 0);
}
/** apih_aj_de: ajuste personal válido (−20, 15, 30) o 0 */
export const ajDe = (ajs: Obj, k: string): number => { const v = ajs[k]; return typeof v === 'number' && [-20, 15, 30].includes(v) ? v : (typeof v === 'string' && /^-?\d+$/.test(v) && [-20, 15, 30].includes(Number(v)) ? Number(v) : 0); };
export const clamp100 = (n: number): number => Math.max(0, Math.min(100, n));

/** apih_puede_config */
export async function puedeConfig(ctx: Ctx, id: string): Promise<boolean> {
  const p = await ctx.perfil();
  if (!p) return false;
  if (await ctx.impersonando()) return false;
  if ((await ctx.congelado()) && !(p.rol === 'admin' && id === 'cfg')) return false;
  if (p.rol === 'admin') return true;
  if (id.startsWith('cfgU:')) return id === 'cfgU:' + p.email;
  if (id === 'cfg' || id === 'ptema') return p.rol === 'editor' && (await ctx.gobierna());
  return p.rol === 'editor';
}
const RANGOS: Record<string, [number, number]> = { umbralCritico: [1, 25], tolDesv: [0, 365], diasSinUpdate: [1, 365], decMaxDias: [1, 365], decEscalaDias: [1, 365], descMax: [50, 2000], propDiasAmb: [1, 730], propDiasRojo: [1, 730], capacidadMax: [1, 100], cieloMeta: [0, 100] };
const CLAVE = /^(cfg|ptema|eventos|pres|ptpl|seq|cfgU:[^\s]{3,200}|psnap:[A-Za-z0-9_.-]{1,60})$/;

/** apih_guardar_ajuste */
export async function guardarAjuste(ctx: Ctx, clave: any, valor: any, version?: any, exigeVersion = false): Promise<Obj> {
  const k = String(clave ?? '').trim();
  if ((await ctx.rol()) === null) deny('sin acceso');
  if (!CLAVE.test(k)) err('clave de configuración no válida', 'p_clave');
  if (!(await puedeConfig(ctx, k))) deny(`sin permiso para guardar «${k}»`);
  // los contadores de ids los lleva el servidor. La pantalla los envía al guardar: a quien no administra se le ignoran (un 403 la dejaría reintentando)
  if (k === 'seq' && (await ctx.rol()) !== 'admin') return { clave: k, ignorado: true };
  const prev = await ctx.uow.row('APIH_Config', k);
  if (k.startsWith('psnap:') && (await ctx.rol()) !== 'admin' && prev && prev.propietario !== (await ctx.email())) deny(`sin permiso para guardar «${k}» (es de otra persona)`);
  const txt = JSON.stringify(valor ?? null);
  if (valor === undefined || valor === null || txt.length > 2_000_000) err('el valor es demasiado grande (máximo 2 MB)', 'p_valor');
  const esObj = isObj(valor), esArr = Array.isArray(valor);
  if (k === 'cfg' || k === 'ptema' || k === 'seq' || k.startsWith('psnap:')) { if (!esObj) err(`«${k}» debe ser un objeto`, 'p_valor'); }
  else if (k.startsWith('cfgU:')) { if (!esObj || !isObj(valor.v) || typeof valor.n !== 'string') err('la preferencia personal debe traer nombre (n) y valores (v)', 'p_valor'); }
  else if (!esObj && !esArr) err(`«${k}» debe ser una lista o un objeto`, 'p_valor');
  if (k === 'seq') for (const [c, v] of Object.entries(valor)) if (contador(v) === null) err(`el contador «${c}» debe ser un número entero entre 0 y 1000000000000`, 'seq.' + c);
  if (k === 'cfg') {
    for (const [c, v] of Object.entries(valor)) {
      const r = RANGOS[c];
      if (r && v !== null && (typeof v !== 'number' || v < r[0] || v > r[1])) err(`«${c}» debe ser un número entre ${r[0]} y ${r[1]}`, 'cfg.' + c);
    }
    if ('areas' in valor && !Array.isArray(valor.areas)) err('«areas» debe ser una lista', 'cfg.areas');
    const at = valor.atencion;
    if (at !== undefined && at !== null && (!Array.isArray(at) || at.length < 1 || at.length > 6 || at.some((x: any) => !isObj(x) || !String(x.n ?? '').trim() || String(x.n).trim().length > 60 || !/^#[0-9A-Fa-f]{6}$/.test(String(x.c ?? '')))))
      err('«niveles de atención» admite de 1 a 6 niveles, cada uno con nombre y color', 'cfg.atencion');
  }
  /* edición concurrente: `version` es la de la fila que la pantalla leyó ('' = no existía). Guardar lo mismo que ya está no es conflicto. */
  if (prev && (exigeVersion || typeof version === 'string') && k !== 'seq') {
    if (prev.datos === 'p1.' + txt || canon(jd(prev)) === canon(valor)) return { clave: k, version: prev.actualizado };
    if (typeof version !== 'string' || version === '') throw new ApihError(`«${k}» ya tiene un valor guardado: recarga antes de reemplazarlo`, '40001', k);
    if (prev.actualizado !== version) conflicto(k);
  }
  if (k === 'cfg' && prev) await exigirCatalogosEnUso(ctx, jd(prev) ?? {}, valor);
  let nueva = '';
  await conInterno(ctx, async () => {
    for (const r of await ctx.uow.rows('APIH_Config')) if (r.id.startsWith(k + '#')) await borrarFilaCmd(ctx, 'APIH_Config', r.id);   // trozos de versiones anteriores
    nueva = (await escribirFila(ctx, 'APIH_Config', k, 'p1.' + txt)).row.actualizado;
  });
  return { clave: k, version: nueva };
}

/* Los pendientes (sem.t) y la importancia de los pasos (sem.aj) los escriben sus propios comandos: el guardado de preferencias que
   envía la pantalla no puede pisarlos con una copia anterior (otra pestaña o sesión de la misma persona). */
async function conPendientesGuardados(ctx: Ctx, clave: any, valor: any): Promise<any> {
  const k = String(clave ?? '').trim();
  if (!k.startsWith('cfgU:') || !isObj(valor) || !isObj(valor.v) || !(await puedeConfig(ctx, k))) return valor;
  const cur = jd(await ctx.uow.row('APIH_Config', k)), sem = isObj(cur?.v) && isObj(cur!.v.sem) ? cur!.v.sem : null;
  if (!sem) return valor;
  const mio: Obj = isObj(valor.v.sem) ? { ...valor.v.sem } : {};
  for (const c of ['t', 'aj']) { if (c in sem) mio[c] = sem[c]; else delete mio[c]; }
  return { ...valor, v: { ...valor.v, sem: mio } };
}

/** apih_sem_leer / apih_sem_poner: preferencias semanales de quien llama (pasos ajustados, pendientes, ocultos) */
async function semLeer(ctx: Ctx): Promise<Obj> {
  const u = jd(await ctx.uow.row('APIH_Config', 'cfgU:' + (await ctx.email())));
  return u && isObj(u.v) && isObj(u.v.sem) ? { ...u.v.sem } : {};
}
async function semPoner(ctx: Ctx, sem: Obj): Promise<void> {
  const mail = await ctx.email(), k = 'cfgU:' + mail;
  if (!(await puedeConfig(ctx, k)) || (await ctx.rol()) === 'lector') deny('sin permiso para editar tus preferencias');
  const cur = jd(await ctx.uow.row('APIH_Config', k)) ?? {};
  const per = await ctx.perfil();
  const n = T(cur, 'n') || per?.nombre || per?.email || mail;
  await guardarAjuste(ctx, k, { n, v: { ...(isObj(cur.v) ? cur.v : {}), sem } });
}

/** apih_ajustar_paso: importancia personal de un paso (Baja −20, Normal 0, Alta 15, Máxima 30) */
export async function ajustarPaso(ctx: Ctx, k: any, aj: any): Promise<Obj> {
  const key = String(k ?? '');
  if (key.trim() === '' || key.length > 120) err('paso no válido', 'p_k');
  const v = aj === null || aj === undefined || aj === '' ? NaN : Number(aj);
  if (![-20, 0, 15, 30].includes(v)) err('la importancia debe ser Baja (−20), Normal (0), Alta (15) o Máxima (30)', 'p_aj');
  const s = await semLeer(ctx), a: Obj = isObj(s.aj) ? { ...s.aj } : {};
  if (v === 0) delete a[key]; else a[key] = v;
  await semPoner(ctx, { ...s, aj: a });
  return { k: key, aj: v };
}

/** apih_guardar_tarea: crea o edita un pendiente personal */
export async function guardarTarea(ctx: Ctx, tarea: any): Promise<Obj> {
  if (!isObj(tarea)) err('el pendiente debe ser un objeto', 'p_tarea');
  const tx = String(tarea.t ?? '').trim();
  if (tx === '') err('escribe qué necesitas hacer', 't');
  if (tx.length > 200) err('El pendiente admite hasta 200 caracteres', 't');
  const cat = ['Trabajo', 'Desarrollo profesional', 'Personal'].includes(tarea.cat) ? tarea.cat : 'Trabajo';
  const f = tarea.f === undefined || tarea.f === null ? '' : String(tarea.f);
  if (f !== '') {
    const y = Number(f.slice(0, 4));
    if (!/^\d{4}-\d{2}-\d{2}$/.test(f) || y < 1900 || y > 2100 || !fechaValida(f)) err('La fecha no es válida', 'f');
  }
  const s = await semLeer(ctx);
  let L: Obj[] = arr(s.t).slice(), id = String(tarea.id ?? '').trim();
  if (id === '') {
    if (L.length >= 300) err('Llegaste al máximo de 300 pendientes: elimina los que ya no uses', 't');
    const n = L.reduce((m, e) => Math.max(m, Number(String(e?.id ?? '').replace(/\D/g, '')) || 0), 0) + 1;
    id = 'T-' + n;
    L.push({ id, t: tx, cat, f, creada: await ctx.hoy(), hecha: '' });
  } else {
    if (!L.some(e => e?.id === id)) err('ese pendiente no existe', 'id');
    L = L.map(e => (e?.id === id ? { ...e, t: tx, cat, f } : e));
  }
  await semPoner(ctx, { ...s, t: L });
  return { id };
}

/** apih_tarea_estado: marcar hecha o eliminar */
export async function tareaEstado(ctx: Ctx, id: any, accion: any): Promise<Obj> {
  if (accion !== 'hecha' && accion !== 'eliminar') err('acción no válida (hecha o eliminar)', 'p_accion');
  const s = await semLeer(ctx), L = arr(s.t);
  if (!L.some(e => e?.id === id)) err('ese pendiente no existe', 'p_id');
  const hoy = await ctx.hoy();
  const N = accion === 'eliminar' ? L.filter(e => e?.id !== id) : L.map(e => (e?.id === id ? { ...e, hecha: hoy } : e));
  await semPoner(ctx, { ...s, t: N });
  return { id, accion };
}

export const ajustes = {
  apih_guardar_ajuste: cmdEscritura(async (ctx, a) => guardarAjuste(ctx, a.p_clave, await conPendientesGuardados(ctx, a.p_clave, a.p_valor), a.p_version, true)),   // reemplazar exige la versión leída
  apih_ajustar_paso: cmdEscritura((ctx, a) => ajustarPaso(ctx, a.p_k, a.p_aj)),
  apih_guardar_tarea: cmdEscritura((ctx, a) => guardarTarea(ctx, a.p_tarea ?? {})),
  apih_tarea_estado: cmdEscritura((ctx, a) => tareaEstado(ctx, a.p_id, a.p_accion)),
};
