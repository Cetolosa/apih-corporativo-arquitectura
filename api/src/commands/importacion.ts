/* Cargas masivas y consumo: apih_cargar_lote, apih_importar_iniciativas, apih_registrar_consumo, apih_confirmar_consumo. */
import { T, arr, objOr, err, deny, isArr, isObj, merge, norm, num, txt, vacio, ApihError, type Obj } from '../lib/j.js';
import { add, dia, fechaValida, fmtFecha, fmtN } from '../lib/fecha.js';
import { Ctx, jd } from '../domain/ctx.js';
import { ventanas } from '../domain/plan.js';
import { bitacora, conInterno, escribirCmd, escribirFila, siguiente } from '../domain/pipeline.js';
import { cmdEscritura } from './tipos.js';
import { compararConAntes, exigirSinCambios, sinCambiosAjenos } from '../domain/concurrencia.js';
import { guardarIniciativa } from './iniciativa.js';
import { guardarHito, catsHito, cierreAutomatico } from './hitos.js';
import { guardarRiesgo } from './gestion.js';

const sinPrefijo = (e: any): string => String(e?.detalle ?? e?.message ?? e).replace(/^APIH:\s*/, '');

/** apih_cargar_lote: aplica filas de hitos, riesgos y fichas; lo inválido se informa sin frenar el resto */
export async function cargarLote(ctx: Ctx, origen: string | null, ini: string | null, items: any): Promise<Obj> {
  if ((await ctx.rol()) === null) deny('sin perfil');
  if (!isArr(items)) err('la carga debe ser una lista');
  if (items.length > 2000) err('la carga supera 2000 filas');
  let n = 0, nh = 0, nr = 0, np = 0; const errs: string[] = [], avs: any[] = [], cerrar = new Set<string>();
  for (const it of items) {
    const mark = ctx.uow.mark();
    try {
      const k = T(it, 'k'), id = txt(it, 'id'), datos = isObj(it?.datos) ? it.datos : {};
      if (isObj(it?.antes) && id !== null && (k === 'ini' || k === 'hito' || k === 'riesgo')) await sinCambiosAjenos(ctx, k === 'ini' ? null : k === 'hito' ? 'APIH_Hitos' : 'APIH_Riesgos', { p_id: id, p_antes: it.antes, p_datos: datos });
      let r: Obj;
      if (k === 'ini') { r = await guardarIniciativa(ctx, id, null, datos); np++; }
      else if (k === 'hito') { r = await guardarHito(ctx, id, datos, true); nh++; if (r.cierrePendiente) cerrar.add(r.cierrePendiente); }
      else if (k === 'riesgo') { r = await guardarRiesgo(ctx, id, datos); nr++; }
      else throw new Error(`tipo de fila desconocido (${k})`);
      n++;
      if (isArr(r.avisos)) avs.push(...r.avisos);
    } catch (e: any) {
      ctx.uow.rollback(mark);
      const d = isObj(it?.datos) ? it.datos : null;
      errs.push(`${T(it, 'k') ?? '?'} ${txt(it, 'id') ?? T(d, 'nombre') ?? T(d, 'desc') ?? 'nuevo'}: ${sinPrefijo(e)}`);
    }
  }
  for (const p of cerrar) await cierreAutomatico(ctx, p);
  if (n > 0) {
    const cuerpo = `${n} cambio(s) aplicados${errs.length > 0 ? `, ${errs.length} omitidos` : ''} (${np} ficha(s), ${nh} hito(s), ${nr} riesgo(s))`;
    await bitacora(ctx, txt({ x: ini }, 'x') ?? null, 'Cambio', [...((origen ?? '') !== '' ? origen! : 'Carga')].slice(0, 120).join('') + ': ' + cuerpo);
  }
  return { ok: n, errores: errs, avisos: avs };
}

/* ---- depuración de datos importados ---- */
const impTxt = (v: any, mx: number): string | undefined => (typeof v === 'string' ? [...v.trim()].slice(0, mx).join('') : undefined);
const impEnm = (v: any): string | undefined => (typeof v === 'string' && /^[^<>"'`=\\]{1,80}$/.test(v.trim()) ? v.trim() : undefined);
const impNum = (v: any, lo: number, hi: number): number | undefined => {
  let n: number;
  if (typeof v === 'number') n = v; else if (typeof v === 'string' && /^-?\d+(\.\d+)?$/.test(v.trim())) n = Number(v.trim()); else return undefined;
  return n >= lo && n <= hi ? n : undefined;
};
const impFec = (v: any): string | undefined => (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && fechaValida(v) && v >= '1900-01-01' && v <= '2100-12-31' ? v : undefined);
const def = <T extends Obj>(o: T): Obj => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined && v !== null));

/** Un texto que no cabe no se recorta: la iniciativa completa queda sin importar, con el motivo */
function exigirTextos(x: Obj): void {
  const cabe = (v: any, mx: number, que: string) => { const n = typeof v === 'string' ? [...v.trim()].length : 0; if (n > mx) err(`${que} tiene ${n} caracteres y admite ${mx}: acórtalo y vuelve a importar`); };
  cabe(x.titulo, 200, 'el título');
  for (const k of ['desc', 'logros', 'proximos', 'bc', 'resumen', 'issue', 'riesgoTxt']) cabe(x[k], 500, `«${k}»`);
  for (const t of arr(x.tags)) cabe(t, 40, 'una etiqueta');
  for (const v of Object.values(objOr(x.faseNota))) cabe(v, 500, 'una nota de fase');
  for (const h of arr(x.hitos)) if (isObj(h)) { cabe(h.nombre, 200, 'el nombre de un hito'); cabe(h.desc, 500, 'la descripción de un hito'); }
  for (const s of arr(x.subfases)) if (isObj(s)) { cabe(s.nombre, 120, 'el nombre de una subfase'); cabe(s.desc, 500, 'la descripción de una subfase'); }
  for (const r of arr(x.riesgos)) if (isObj(r)) { cabe(r.desc, 500, 'la descripción de un riesgo'); cabe(r.mit, 500, 'la mitigación de un riesgo'); }
}

/** apih_importar_iniciativas */
export async function importarIniciativas(ctx: Ctx, items: any): Promise<Obj> {
  const per = await ctx.uow.perfil(ctx.real);
  if (!per || per.rol !== 'admin' || !per.activo || (await ctx.impersonando())) deny('solo el rol Administra puede importar iniciativas');
  if (await ctx.congelado()) deny('la organización está en modo solo lectura');
  if (!isArr(items) || items.length === 0) err('el archivo no trae iniciativas');
  const hoy = await ctx.hoy();
  const cats = await catsHito(ctx);
  const fall = [...(await ctx.fases(false)), ...(await ctx.fases(true))];
  const creadas: Obj[] = [], omitidas: string[] = []; let avisos: string[] = []; let nh = 0, nr = 0, ns = 0, nini = 0;
  return conInterno(ctx, async () => {
    for (const x of items) {
      const sNh = nh, sNr = nr, sNs = ns, sNini = nini, sAv = avisos.length, mark = ctx.uow.mark();
      try {
        if (!isObj(x) || (T(x, 'titulo') ?? '').trim() === '') { omitidas.push('(sin título)'); continue; }
        const dup = (await ctx.uow.rowsDe(['APIH_Proyectos', 'APIH_Propuestas'])).some(r => { const j = jd(r); return !!j && norm(T(j, 'titulo')) === norm(T(x, 'titulo')); });
        if (dup) { omitidas.push(T(x, 'titulo')!.trim()); continue; }
        const pr = T(x, 'tipo') === 'Propuesta', lst = pr ? 'APIH_Propuestas' : 'APIH_Proyectos', pre = pr ? 'PROP' : 'PRJ';
        const fs = await ctx.fases(pr);
        exigirTextos(x);
        const san = def({
          titulo: impTxt(x.titulo, 200), desc: impTxt(x.desc, 500), logros: impTxt(x.logros, 500), proximos: impTxt(x.proximos, 500), bc: impTxt(x.bc, 500), resumen: impTxt(x.resumen, 500), issue: impTxt(x.issue, 500), riesgoTxt: impTxt(x.riesgoTxt, 500),
          lider: impEnm(x.lider), sponsor: impEnm(x.sponsor), negocio: impEnm(x.negocio), proveedor: impEnm(x.proveedor), area: impEnm(x.area), categoria: impEnm(x.categoria), prioridad: impEnm(x.prioridad), moneda: impEnm(x.moneda), rag: impEnm(x.rag),
          fase: fs.includes(T(x, 'fase') ?? '\u0000') ? x.fase : undefined,
          avance: impNum(x.avance, 0, 100), presupuesto: impNum(x.presupuesto, 0, 1e12), gastado: impNum(x.gastado, 0, 1e12), beneficio: impNum(x.beneficio, 0, 1e12),
          inicioPlan: impFec(x.inicioPlan), finPlan: impFec(x.finPlan), finEst: impFec(x.finEst), creada: impFec(x.creada), faseDesde: impFec(x.faseDesde), inicioReal: impFec(x.inicioReal), finReal: impFec(x.finReal),
          deps: isArr(x.deps) ? x.deps.filter((d: any) => typeof d === 'string' && /^[A-Za-z0-9_-]{1,20}$/.test(d)) : undefined,
          tags: isArr(x.tags) ? x.tags.filter((t: any) => typeof t === 'string' && t.trim() !== '').map((t: string) => [...t.trim()].slice(0, 40).join('')) : undefined,
        });
        const nid = await siguiente(ctx, pre, lst);
        let n: Obj = merge({
          tipo: pr ? 'Propuesta' : 'Proyecto', legacy: '', creada: hoy, faseDesde: hoy, origen: 'importación', est: [], hist: [[hoy, san.avance ?? 0]], tags: [], rec: null, folio: '', oc: '', ahorroReal: 0, inicioReal: null,
          estado: pr ? 'Vigente' : 'En curso', propuestaOrigen: null, estadoMotivo: '', estadoRev: null, rag: 'Verde', avance: 0, gastado: 0, proyecto: null, deps: [],
          area: 'BISE', fase: fs[0], prioridad: 'Media', presupuesto: 0, logros: '', proximos: '', sponsor: '', lider: '', desc: '',
        }, san, { id: nid, actualizada: hoy });
        if (!pr && !('fase' in san)) n = merge(n, { fase: 'Planificación' });
        n = merge(n, { finEst: (n.finEst === undefined ? undefined : n.finEst) ?? n.finPlan ?? null });
        await escribirFila(ctx, lst, nid, 'p1.' + JSON.stringify(n)); nini++;
        // hitos
        const hids: string[] = [];
        if (isArr(x.hitos)) {
          let k = 0;
          for (const h of x.hitos) {
            hids[k] = ''; const kk = k++;
            if (!isObj(h) || typeof h.nombre !== 'string' || h.nombre.trim() === '') continue;
            const base = typeof n.inicioPlan === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(n.inicioPlan) ? n.inicioPlan : hoy;
            const hf = impFec(h.fecha) ?? add(base, Math.round(impNum(h.dias, -3650, 3650) ?? 0));
            const ok = T(h, 'completado') === 'true';
            const hid = await siguiente(ctx, 'HIT', 'APIH_Hitos');
            let hq: Obj = def({
              id: hid, ini: nid, nombre: [...h.nombre.trim()].slice(0, 200).join(''), fase: fall.includes(T(h, 'fase') ?? '\u0000') ? h.fase : n.fase, fecha: hf, completado: ok,
              fechaReal: ok ? (impFec(h.fechaReal) ?? hf) : undefined,
              resp: impEnm(h.resp) || (T(n, 'lider') ?? '') || '',
              cat: cats.includes(impEnm(h.cat) ?? '') ? impEnm(h.cat) : undefined,
              desc: (T(h, 'desc') ?? '').trim() !== '' ? impTxt(h.desc, 500) : undefined,
            });
            hq.completado = ok;
            if (!ok) hq = merge(hq, { fechaReal: null });
            await escribirFila(ctx, 'APIH_Hitos', hid, 'p1.' + JSON.stringify(hq));
            hids[kk] = hid; nh++;
          }
        }
        n = jd(await ctx.uow.row(lst, nid))!;
        if (isObj(x.faseNota)) {
          const fnota: Obj = {};
          for (const fx of fs) { const v = x.faseNota[fx]; if (typeof v === 'string' && v.trim() !== '') fnota[fx] = [...v.trim()].slice(0, 500).join(''); }
          if (Object.keys(fnota).length) n = merge(n, { faseNota: fnota });
        }
        // subfases
        let subs: Obj[] = [];
        if (isArr(x.subfases)) {
          const cur = jd(await ctx.uow.row(lst, nid))!, v = await ventanas(ctx, cur, nid, pr), tit = T(n, 'titulo');
          for (const s of x.subfases) {
            if (!isObj(s) || typeof s.nombre !== 'string') continue;
            const m = [...s.nombre.trim()].slice(0, 120).join('');
            if (m === '') { avisos.push(`${tit}: Subfase sin nombre válido (texto de hasta 120 caracteres; se omite)`); continue; }
            const faseSf = T(s, 'fase');
            if (faseSf === null || !fs.includes(faseSf)) { avisos.push(`${tit}: Subfase «${m}»: fase inválida para ${pr ? 'propuesta' : 'proyecto'}`); continue; }
            const w = v.find(e => T(e, 'fase') === faseSf);
            if (!w || T(w, 'ini') === null || T(w, 'fin') === null) { avisos.push(`${tit}: Subfase «${m}»: la fase ${faseSf} no tiene fechas`); continue; }
            const iniSf = impFec(s.inicio) ?? T(w, 'ini')!, finSf = impFec(s.fin) ?? T(w, 'fin')!;
            if (finSf < iniSf) { avisos.push(`${tit}: Subfase «${m}»: fechas inválidas`); continue; }
            if (iniSf < T(w, 'ini')! || finSf > T(w, 'fin')!) { avisos.push(`${tit}: Subfase «${m}»: debe quedar dentro de ${faseSf} (${fmtFecha(T(w, 'ini'))} → ${fmtFecha(T(w, 'fin'))})`); continue; }
            const ya = subs.findIndex(e => ((impEnm(s.id) ?? '') !== '' && T(e, 'id') === T(s, 'id')) || (T(e, 'fase') === faseSf && norm(T(e, 'nombre')) === norm(m)));
            const sfx = def({ nombre: m, fase: faseSf, inicio: iniSf, fin: finSf, resp: impEnm(s.resp) ?? '', desc: (T(s, 'desc') ?? '').trim() !== '' ? impTxt(s.desc, 500) : undefined });
            if (ya >= 0) subs[ya] = merge(subs[ya], sfx);
            else {
              if (subs.length >= 60) { avisos.push(`${tit}: Subfase «${m}»: máximo 60 por iniciativa`); continue; }
              const mxn = subs.reduce((a, e) => Math.max(a, Number(/SF(\d+)$/.exec(T(e, 'id') ?? '')?.[1] ?? 0)), 0);
              subs.push(merge(sfx, { id: `${nid}-SF${mxn + 1}` }));
            }
          }
          if (subs.length > 0) { n = merge(n, { subfases: subs }); ns += subs.length; }
        }
        await escribirFila(ctx, lst, nid, 'p1.' + JSON.stringify(n));
        // referencia de subfase en cada hito
        if (isArr(x.hitos)) {
          let k = 0;
          for (const h of x.hitos) {
            const hid = hids[k++];
            if (!hid || !isObj(h) || typeof h.subfase !== 'string' || h.subfase.trim() === '') continue;
            const ref = h.subfase.trim(), hh = jd(await ctx.uow.row('APIH_Hitos', hid))!;
            const sf = subs.find(e => T(e, 'id') === ref) ?? subs.find(e => norm(T(e, 'nombre')) === norm(ref) && T(e, 'fase') === T(hh, 'fase')) ?? subs.find(e => norm(T(e, 'nombre')) === norm(ref));
            if (!sf) { avisos.push(`${T(n, 'titulo')}: el hito «${T(hh, 'nombre')}» apunta a una subfase que no existe (${ref})`); continue; }
            if (T(sf, 'fase') !== T(hh, 'fase')) { avisos.push(`${T(n, 'titulo')}: el hito «${T(hh, 'nombre')}» es de ${T(hh, 'fase')} y la subfase «${T(sf, 'nombre')}» de ${T(sf, 'fase')} (sin subfase)`); continue; }
            await escribirFila(ctx, 'APIH_Hitos', hid, 'p1.' + JSON.stringify(merge(hh, { subfase: T(sf, 'id') })));
          }
        }
        // riesgos
        if (isArr(x.riesgos)) {
          for (const r of x.riesgos) {
            if (!isObj(r) || typeof r.desc !== 'string' || r.desc.trim() === '') continue;
            const rq = def({ desc: impTxt(r.desc, 500), cat: impEnm(r.cat), dueno: impEnm(r.dueno), mit: impTxt(r.mit, 500), estado: impEnm(r.estado), prob: impNum(r.prob, 1, 5), imp: impNum(r.imp, 1, 5), fIdent: impFec(r.fIdent), fRev: impFec(r.fRev) });
            const hid = await siguiente(ctx, 'RSK', 'APIH_Riesgos');
            await escribirFila(ctx, 'APIH_Riesgos', hid, 'p1.' + JSON.stringify(merge({ id: hid, ini: nid, cat: 'Técnico', prob: 3, imp: 3, estado: 'Abierto', dueno: T(n, 'lider') ?? '', fIdent: hoy, fRev: add(hoy, 30), mit: '' }, rq)));
            nr++;
          }
        }
        await bitacora(ctx, nid, 'Cambio', (pr ? 'Propuesta importada: ' : 'Proyecto importado: ') + T(n, 'titulo')
          + (isArr(x.hitos) ? ` (${x.hitos.length} hitos${isArr(x.riesgos) ? `, ${x.riesgos.length} riesgos` : ''})` : ''));
        if (hids.some(Boolean)) await cierreAutomatico(ctx, nid);
        creadas.push({ id: nid, titulo: T(n, 'titulo') });
      } catch (e: any) {
        ctx.uow.rollback(mark);
        nh = sNh; nr = sNr; ns = sNs; nini = sNini;
        avisos = [...avisos.slice(0, sAv), `${(T(x, 'titulo') ?? '(sin título)').trim()}: no se importó — ${sinPrefijo(e).replace(/^APIH: /, '')}`];
      }
    }
    for (const av of avisos) await bitacora(ctx, null, 'Cambio', 'Importación: ' + av);
    return { creadas, omitidas, avisos, hitos: nh, riesgos: nr, subfases: ns };
  });
}

/** apih_registrar_consumo */
export async function registrarConsumo(ctx: Ctx, id: string, gastado: any, nota: string | null, antes?: Obj): Promise<Obj> {
  const ir = await ctx.puedeIni(id), i = jd(ir)!;
  if (!(await ctx.veMontos())) deny('tu rol no registra montos');
  const g = typeof gastado === 'number' ? gastado : typeof gastado === 'string' && /^-?\d+(\.\d+)?$/.test(gastado.trim()) ? Number(gastado) : null;
  if (g === null || g < 0) err('el consumo debe ser un número mayor o igual a 0', 'gastado');
  const nt = (nota ?? '').trim();
  if ([...nt].length > 1000) err('el comentario admite hasta 1000 caracteres', 'nota');
  const a = (T(i, 'gastado') ?? '') === '' ? 0 : Number(T(i, 'gastado'));
  if (antes && 'gastado' in antes) exigirSinCambios(a, Number(antes.gastado ?? 0), g, 'gastado');
  await escribirCmd(ctx, ir.lista, id, merge(i, { gastado: g }));
  const pres = (T(i, 'presupuesto') ?? '') === '' ? null : Number(T(i, 'presupuesto'));
  await bitacora(ctx, id, a !== g ? 'Cambio' : 'Comentario', `[Misión del mes · Presupuesto] Consumido ${fmtN(a)} → ${fmtN(g)} de ${fmtN(pres)}` + (nt !== '' ? '. ' + nt : ''));
  return { id, gastado: g };
}
export async function confirmarConsumo(ctx: Ctx, id: string, antes?: Obj): Promise<Obj> {
  const ir = await ctx.puedeIni(id), i = jd(ir)!;
  const f = (k: string) => ((T(i, k) ?? '') === '' ? null : Number(T(i, k)));
  if (!(await ctx.veMontos())) deny('tu rol no registra montos');
  if (antes) compararConAntes(i, antes, antes);   // no se confirma una cifra distinta de la que la persona veía
  await bitacora(ctx, id, 'Comentario', `[Misión del mes · Presupuesto] Consumo confirmado sin cambios (${fmtN(f('gastado'))} de ${fmtN(f('presupuesto'))})`);
  return { id };
}

export const importacion = {
  apih_cargar_lote: cmdEscritura(async (ctx, a) => cargarLote(ctx, a.p_origen ?? null, a.p_ini ?? null, a.p_items)),
  apih_importar_iniciativas: cmdEscritura(async (ctx, a) => importarIniciativas(ctx, a.p_items)),
  apih_registrar_consumo: cmdEscritura(async (ctx, a) => registrarConsumo(ctx, a.p_id, a.p_gastado, a.p_nota ?? null, isObj(a.p_antes) ? a.p_antes : undefined)),
  apih_confirmar_consumo: cmdEscritura(async (ctx, a) => confirmarConsumo(ctx, a.p_id, isObj(a.p_antes) ? a.p_antes : undefined)),
};
void num; void vacio; void dia; void arr; void ApihError;
