/* Cargas masivas y consumo: apih_cargar_lote, apih_importar_iniciativas, apih_registrar_consumo, apih_confirmar_consumo. */
import { T, arr, objOr, err, deny, isArr, isObj, merge, norm, num, txt, vacio, ApihError, type Obj } from '../lib/j.js';
import { add, dia, fechaValida, fmtFecha, fmtN } from '../lib/fecha.js';
import { Ctx, jd } from '../domain/ctx.js';
import { ventanas } from '../domain/plan.js';
import { bitacora, conInterno, escribirCmd, escribirFila, siguiente } from '../domain/pipeline.js';
import { cmdEscritura, bool } from './tipos.js';
import { compararConAntes, exigirSinCambios, sinCambiosAjenos } from '../domain/concurrencia.js';
import { guardarIniciativa } from './iniciativa.js';
import { guardarHito, catsHito, cierreAutomatico } from './hitos.js';
import { guardarRiesgo } from './gestion.js';
import { claveHito, hitoRepetido, riesgoRepetido } from '../domain/identidad.js';
import { estadosSinCompuerta, pideMotivo, pideRevision } from '../domain/estados.js';

const sinPrefijo = (e: any): string => String(e?.detalle ?? e?.message ?? e).replace(/^APIH:\s*/, '');

const ver = (x: any): string => (x === '' || x == null ? '—' : String(x).slice(0, 70));
const escalar = (v: any) => v === null || ['string', 'number', 'boolean'].includes(typeof v);
const mismo = (a: any, b: any) => (a ?? '') === (b ?? '') || String(a ?? '') === String(b ?? '');

/** apih_cargar_lote: aplica filas de hitos, riesgos y fichas; lo inválido o repetido se informa sin frenar el resto.
 *  Con p_simular=true hace lo mismo y lo deshace: la vista previa es exactamente lo que pasaría al aplicar. */
export async function cargarLote(ctx: Ctx, origen: string | null, ini: string | null, items: any, simular = false): Promise<Obj> {
  if ((await ctx.rol()) === null) deny('sin perfil');
  if (!isArr(items)) err('la carga debe ser una lista');
  if (items.length > 2000) err('la carga supera 2000 filas');
  let n = 0, nh = 0, nr = 0, np = 0; const errs: string[] = [], om: string[] = [], avs: any[] = [], cerrar = new Set<string>();
  const tocados = new Map<string, Set<string>>();
  const inicio = ctx.uow.mark();
  for (const it of items) {
    const mark = ctx.uow.mark();
    const k = T(it, 'k'), id = txt(it, 'id'), datos: Obj = isObj(it?.datos) ? { ...it.datos } : {};
    const rot = `${k ?? '?'} ${id ?? T(datos, 'nombre') ?? T(datos, 'desc') ?? 'nuevo'}`;
    const lista = k === 'hito' ? 'APIH_Hitos' : 'APIH_Riesgos';
    const leer = async (): Promise<Obj | null> => (id === null ? null : jd(k === 'ini' ? await ctx.ini(id) : await ctx.uow.row(lista, id)) ?? null);
    try {
      if (k !== 'ini' && k !== 'hito' && k !== 'riesgo') throw new Error(`tipo de fila desconocido (${k})`);
      if (id !== null) {   // la segunda fila del mismo registro no pisa en silencio a la primera
        const prev = tocados.get(`${k}:${id}`) ?? new Set<string>(), ks = Object.keys(datos);
        if (ks.some(x => prev.has(x))) { om.push(`${rot}: fila repetida en la carga (se omite)`); continue; }
        ks.forEach(x => prev.add(x)); tocados.set(`${k}:${id}`, prev);
      }
      const antes = await leer();
      if (k !== 'ini') await ctx.puedeIni(T(antes ?? datos, 'ini'));   // nada se informa sobre lo que no se puede editar
      if (k === 'hito' && 'fechaReal' in datos) {
        if (!mismo(antes?.fechaReal, datos.fechaReal)) om.push(`${rot}: fechaReal ${ver(datos.fechaReal)} no se importa (la registra el sistema al completar el hito)`);
        delete datos.fechaReal;
        if (id !== null && !Object.keys(datos).length) continue;
      }
      if (id === null && k !== 'ini' && (k === 'hito' ? await hitoRepetido(ctx, T(datos, 'ini') ?? '', datos.nombre, datos.fase) : await riesgoRepetido(ctx, T(datos, 'ini') ?? '', datos.desc))) {
        om.push(`${rot}: ya existe (se omite)`); continue;
      }
      if (isObj(it?.antes) && id !== null) await sinCambiosAjenos(ctx, k === 'ini' ? null : lista, { p_id: id, p_antes: it.antes, p_datos: datos });
      let r: Obj;
      if (k === 'ini') r = await guardarIniciativa(ctx, id, null, datos);
      else if (k === 'hito') { r = await guardarHito(ctx, id, datos, true); if (r.cierrePendiente) cerrar.add(r.cierrePendiente); }
      else r = await guardarRiesgo(ctx, id, datos);
      if (antes) {   // lo informado es lo que quedó guardado, no lo pedido
        const despues = (await leer())!;
        const pedidos = Object.keys(datos).filter(x => escalar(datos[x]) && !mismo(antes[x], datos[x]));
        const sinEfecto = pedidos.filter(x => mismo(antes[x], despues[x]));
        if (sinEfecto.length && sinEfecto.length === Object.keys(datos).length) { ctx.uow.rollback(mark); om.push(`${rot}: no produjo cambios`); continue; }
        om.push(...sinEfecto.map(x => `${rot}: ${x} no se aplica`));
      }
      n++; if (k === 'ini') np++; else if (k === 'hito') nh++; else nr++;
      if (isArr(r.avisos)) avs.push(...r.avisos);
    } catch (e: any) {
      ctx.uow.rollback(mark);
      errs.push(`${rot}: ${sinPrefijo(e)}`);
    }
  }
  for (const p of cerrar) await cierreAutomatico(ctx, p);
  if (simular) { ctx.uow.rollback(inicio); return { vistaPrevia: true, ok: n, errores: errs, omitidos: om, avisos: avs }; }
  if (n > 0) {
    const nOm = errs.length + om.length;
    const cuerpo = `${n} cambio(s) aplicados${nOm > 0 ? `, ${nOm} omitidos` : ''} (${np} ficha(s), ${nh} hito(s), ${nr} riesgo(s))`;
    await bitacora(ctx, txt({ x: ini }, 'x') ?? null, 'Cambio', [...((origen ?? '') !== '' ? origen! : 'Carga')].slice(0, 120).join('') + ': ' + cuerpo);
  }
  return { vistaPrevia: false, ok: n, errores: errs, omitidos: om, avisos: avs };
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
/* lo que la depuración descarta se informa: el archivo no pierde datos en silencio (lo que no cabe, exigirTextos) */
const TEXTOS = ['titulo', 'desc', 'logros', 'proximos', 'bc', 'resumen', 'issue', 'riesgoTxt', 'problema', 'objetivos', 'resultadoNota', 'motivoAlta'];
const OTROS = ['lider', 'sponsor', 'negocio', 'proveedor', 'area', 'categoria', 'prioridad', 'moneda', 'rag', 'fase', 'avance', 'presupuesto', 'gastado', 'beneficio', 'inicioPlan', 'finPlan', 'finEst', 'creada', 'faseDesde', 'inicioReal', 'finReal', 'clasif', 'gasto', 'contrato', 'usuarios', 'solicitante', 'ahorroReal', 'tipoIni', 'score'];
const OPCIONES: Record<string, string[]> = { clasif: ['Táctico', 'Estratégico'], gasto: ['OPEX', 'CAPEX'], contrato: ['Sin contrato', 'Con contrato', 'En negociación'] };
/* lo que cada fila admite: cualquier otro dato del archivo se informa, nunca se descarta en silencio */
const ADMITE = {
  ini: [...TEXTOS, ...OTROS, 'deps', 'tags', 'tipo', 'estado', 'estadoMotivo', 'estadoRev', 'hitos', 'riesgos', 'subfases', 'faseNota'],
  hito: ['nombre', 'fase', 'fecha', 'dias', 'completado', 'fechaReal', 'resp', 'cat', 'desc', 'subfase', 'peso'],
  riesgo: ['desc', 'cat', 'dueno', 'mit', 'estado', 'prob', 'imp', 'fIdent', 'fRev'],
  subfase: ['id', 'nombre', 'fase', 'inicio', 'fin', 'resp', 'desc'],
};
const noAdmitidos = (rot: string, o: Obj, clase: keyof typeof ADMITE): string[] =>
  Object.keys(o).filter(k => !k.startsWith('_') && !ADMITE[clase].includes(k) && trae(o[k])).map(k => `${rot}: «${k}» no se importa (no se admite por esta vía)`);
const impOpc = (k: string, v: any): string | undefined => (OPCIONES[k].includes(impEnm(v) ?? '') ? impEnm(v) : undefined);
const impScore = (v: any): Obj | undefined => {
  if (!isObj(v)) return undefined;
  const o = def(Object.fromEntries(['estrategia', 'valor', 'esfuerzo', 'riesgo'].map(k => [k, impNum((v as Obj)[k], 1, 5)])));
  return Object.keys(o).length === Object.keys(v).length && Object.keys(o).length ? o : undefined;
};
/** El estado del archivo se respeta o la iniciativa no entra: entrar como activa una pausada o cerrada alteraría las cifras */
function estadoImportado(x: Obj, esProp: boolean): Obj {
  const e = String(x.estado ?? '').trim(), inicial = esProp ? 'Vigente' : 'En curso';
  if (e === '' || e === inicial) return {};
  if (!estadosSinCompuerta(esProp).includes(e)) err(`el estado «${e.slice(0, 40)}» no se puede fijar al importar: quita «estado» y cámbialo en la app, que valida sus condiciones`);
  const motivo = String(x.estadoMotivo ?? '').trim(), rev = impFec(x.estadoRev);
  if (pideMotivo(e) && motivo === '') err(`el estado «${e}» necesita «estadoMotivo»: agrégalo y vuelve a importar`);
  if (pideRevision(e) && !rev) err(`el estado «${e}» necesita «estadoRev» (fecha de revisión AAAA-MM-DD): agrégala y vuelve a importar`);
  return def({ estado: e, estadoMotivo: motivo || undefined, estadoRev: pideRevision(e) ? rev : undefined });
}
const trae = (v: any) => v !== undefined && v !== null && v !== '';
const noValido = (k: string) => `«${k}» con un valor no válido (se ignora)`;
const depurado = (tit: string, x: Obj, san: Obj): string[] => [
  ...[...TEXTOS, ...OTROS].filter(k => trae(x[k]) && san[k] === undefined).map(k => `${tit}: ${noValido(k)}`),
  ...(trae(x.tipo) && !['Proyecto', 'Propuesta'].includes(x.tipo) ? [`${tit}: ${noValido('tipo')}`] : []),
  ...['estadoMotivo', 'estadoRev'].filter(k => trae(x[k]) && san[k] === undefined).map(k => `${tit}: «${k}» no se importa (el estado de la iniciativa no lo usa o no es válido)`),
  ...noAdmitidos(tit, x, 'ini'),
  ...['deps', 'tags'].filter(k => trae(x[k])).flatMap(k => !isArr(x[k]) ? [`${tit}: ${noValido(k)}`] : x[k].length > (san[k]?.length ?? 0) ? [`${tit}: «${k}» trae elementos no válidos (se ignoran)`] : []),
];
/** campos de una fila (hito, subfase, riesgo) que no superan la depuración: se informan uno a uno */
const descartes = (rot: string, o: Obj, reglas: Record<string, (v: any) => unknown>): string[] =>
  Object.entries(reglas).filter(([k, f]) => trae(o[k]) && f(o[k]) === undefined).map(([k]) => `${rot}: ${noValido(k)}`);
const conDatos = (o: any, sin: string): boolean => !isObj(o) || Object.entries(o).some(([k, v]) => k !== sin && trae(v));
const def = <T extends Obj>(o: T): Obj => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined && v !== null));

/** Un texto que no cabe no se recorta: la iniciativa completa queda sin importar, con el motivo */
function exigirTextos(x: Obj): void {
  const cabe = (v: any, mx: number, que: string) => { const n = typeof v === 'string' ? [...v.trim()].length : 0; if (n > mx) err(`${que} tiene ${n} caracteres y admite ${mx}: acórtalo y vuelve a importar`); };
  cabe(x.titulo, 200, 'el título');
  for (const k of [...TEXTOS.slice(1), 'estadoMotivo']) cabe(x[k], 500, `«${k}»`);
  for (const t of arr(x.tags)) cabe(t, 40, 'una etiqueta');
  for (const v of Object.values(objOr(x.faseNota))) cabe(v, 500, 'una nota de fase');
  for (const h of arr(x.hitos)) if (isObj(h)) { cabe(h.nombre, 200, 'el nombre de un hito'); cabe(h.desc, 500, 'la descripción de un hito'); }
  for (const s of arr(x.subfases)) if (isObj(s)) { cabe(s.nombre, 120, 'el nombre de una subfase'); cabe(s.desc, 500, 'la descripción de una subfase'); }
  for (const r of arr(x.riesgos)) if (isObj(r)) { cabe(r.desc, 500, 'la descripción de un riesgo'); cabe(r.mit, 500, 'la mitigación de un riesgo'); }
}

/** apih_importar_iniciativas */
export async function importarIniciativas(ctx: Ctx, items: any, simular = false): Promise<Obj> {
  const per = await ctx.uow.perfil(ctx.real);
  if (!per || per.rol !== 'admin' || !per.activo || (await ctx.impersonando())) deny('solo el rol Administra puede importar iniciativas');
  if (await ctx.congelado()) deny('la organización está en modo solo lectura');
  if (!isArr(items) || items.length === 0) err('el archivo no trae iniciativas');
  const hoy = await ctx.hoy();
  const cats = await catsHito(ctx);
  const met = (await ctx.cfg()).metodo, tipos = arr(isObj(met) ? met.tipos : null).map(t => T(t, 'nombre'));
  const fall = [...(await ctx.fases(false)), ...(await ctx.fases(true))];
  const creadas: Obj[] = [], omitidas: string[] = []; let avisos: string[] = []; let nh = 0, nr = 0, ns = 0, nini = 0;
  const inicio = ctx.uow.mark();
  const res = await conInterno(ctx, async () => {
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
          problema: impTxt(x.problema, 500), objetivos: impTxt(x.objetivos, 500), resultadoNota: impTxt(x.resultadoNota, 500), motivoAlta: impTxt(x.motivoAlta, 500),
          clasif: impOpc('clasif', x.clasif), gasto: impOpc('gasto', x.gasto), contrato: impOpc('contrato', x.contrato), usuarios: impEnm(x.usuarios), solicitante: impEnm(x.solicitante),
          ahorroReal: impNum(x.ahorroReal, 0, 1e12), tipoIni: tipos.includes(impEnm(x.tipoIni) ?? '') ? impEnm(x.tipoIni) : undefined, score: impScore(x.score),
          ...estadoImportado(x, pr),
          titulo: impTxt(x.titulo, 200), desc: impTxt(x.desc, 500), logros: impTxt(x.logros, 500), proximos: impTxt(x.proximos, 500), bc: impTxt(x.bc, 500), resumen: impTxt(x.resumen, 500), issue: impTxt(x.issue, 500), riesgoTxt: impTxt(x.riesgoTxt, 500),
          lider: impEnm(x.lider), sponsor: impEnm(x.sponsor), negocio: impEnm(x.negocio), proveedor: impEnm(x.proveedor), area: impEnm(x.area), categoria: impEnm(x.categoria), prioridad: impEnm(x.prioridad), moneda: impEnm(x.moneda), rag: impEnm(x.rag),
          fase: fs.includes(T(x, 'fase') ?? '\u0000') ? x.fase : undefined,
          avance: impNum(x.avance, 0, 100), presupuesto: impNum(x.presupuesto, 0, 1e12), gastado: impNum(x.gastado, 0, 1e12), beneficio: impNum(x.beneficio, 0, 1e12),
          inicioPlan: impFec(x.inicioPlan), finPlan: impFec(x.finPlan), finEst: impFec(x.finEst), creada: impFec(x.creada), faseDesde: impFec(x.faseDesde), inicioReal: impFec(x.inicioReal), finReal: impFec(x.finReal),
          deps: isArr(x.deps) ? x.deps.filter((d: any) => typeof d === 'string' && /^[A-Za-z0-9_-]{1,20}$/.test(d)) : undefined,
          tags: isArr(x.tags) ? x.tags.filter((t: any) => typeof t === 'string' && t.trim() !== '').map((t: string) => [...t.trim()].slice(0, 40).join('')) : undefined,
        });
        const tt0 = T(x, 'titulo')!.trim();
        avisos.push(...depurado(tt0, x, san));
        if (isArr(san.deps)) {
          const hay: string[] = [];
          for (const d of san.deps) { if (await ctx.ini(d)) hay.push(d); else avisos.push(`${tt0}: la dependencia ${d} no existe (se ignora)`); }
          san.deps = hay;
        }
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
          let k = 0; const vistos = new Set<string>();
          for (const h of x.hitos) {
            hids[k] = ''; const kk = k++;
            if (!isObj(h) || typeof h.nombre !== 'string' || h.nombre.trim() === '') {
              if (conDatos(h, 'nombre')) avisos.push(`${tt0}: fila ${kk + 1} de hitos sin nombre (se omite)`);
              continue;
            }
            const nom = [...h.nombre.trim()].slice(0, 200).join(''), faseH = fall.includes(T(h, 'fase') ?? '\u0000') ? h.fase : n.fase;
            if (vistos.has(claveHito(nom, faseH))) { avisos.push(`${tt0}: hito «${nom}» repetido en ${faseH} (se omite)`); continue; }
            vistos.add(claveHito(nom, faseH));
            if (trae(h.fase) && h.fase !== faseH) avisos.push(`${tt0}: hito «${nom}»: fase «${h.fase}» no válida (queda en ${faseH})`);
            if (trae(h.fecha) && !impFec(h.fecha)) avisos.push(`${tt0}: hito «${nom}»: fecha «${h.fecha}» no válida (se calcula)`);
            if (trae(h.cat) && !cats.includes(impEnm(h.cat) ?? '')) avisos.push(`${tt0}: hito «${nom}»: categoría «${h.cat}» no válida (se ignora)`);
            const base = typeof n.inicioPlan === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(n.inicioPlan) ? n.inicioPlan : hoy;
            const hf = impFec(h.fecha) ?? add(base, Math.round(impNum(h.dias, -3650, 3650) ?? 0));
            const ok = T(h, 'completado') === 'true';
            avisos.push(...noAdmitidos(`${tt0}: hito «${nom}»`, h, 'hito'));
            if (trae(h.completado) && !['true', 'false'].includes(T(h, 'completado') ?? '')) avisos.push(`${tt0}: hito «${nom}»: ${noValido('completado')}`);
            if (!ok && impFec(h.fechaReal)) avisos.push(`${tt0}: hito «${nom}»: «fechaReal» no se importa (el hito no está completado)`);
            avisos.push(...descartes(`${tt0}: hito «${nom}»`, h, { resp: impEnm, dias: v => impNum(v, -3650, 3650), fechaReal: impFec, peso: v => impNum(v, 0, 100) }));
            const hid = await siguiente(ctx, 'HIT', 'APIH_Hitos');
            let hq: Obj = def({
              id: hid, ini: nid, nombre: nom, fase: faseH, fecha: hf, completado: ok,
              fechaReal: ok ? (impFec(h.fechaReal) ?? hf) : undefined,
              resp: impEnm(h.resp) || (T(n, 'lider') ?? '') || '',
              cat: cats.includes(impEnm(h.cat) ?? '') ? impEnm(h.cat) : undefined,
              desc: (T(h, 'desc') ?? '').trim() !== '' ? impTxt(h.desc, 500) : undefined,
              peso: impNum(h.peso, 0, 100),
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
        if (trae(x.faseNota)) {
          if (!isObj(x.faseNota)) avisos.push(`${tt0}: ${noValido('faseNota')}`);
          else for (const [fx, v] of Object.entries(x.faseNota)) if (trae(v) && (!fs.includes(fx) || typeof v !== 'string')) avisos.push(`${tt0}: nota de fase «${fx}» no válida (se ignora)`);
        }
        // subfases
        let subs: Obj[] = [];
        if (isArr(x.subfases)) {
          const cur = jd(await ctx.uow.row(lst, nid))!, v = await ventanas(ctx, cur, nid, pr), tit = T(n, 'titulo');
          for (const s of x.subfases) {
            if (!isObj(s) || typeof s.nombre !== 'string') { if (conDatos(s, 'nombre')) avisos.push(`${tt0}: subfase sin nombre (se omite)`); continue; }
            const m = [...s.nombre.trim()].slice(0, 120).join('');
            if (m === '') { avisos.push(`${tit}: Subfase sin nombre válido (texto de hasta 120 caracteres; se omite)`); continue; }
            const faseSf = T(s, 'fase');
            if (faseSf === null || !fs.includes(faseSf)) { avisos.push(`${tit}: Subfase «${m}»: fase inválida para ${pr ? 'propuesta' : 'proyecto'}`); continue; }
            const w = v.find(e => T(e, 'fase') === faseSf);
            if (!w || T(w, 'ini') === null || T(w, 'fin') === null) { avisos.push(`${tit}: Subfase «${m}»: la fase ${faseSf} no tiene fechas`); continue; }
            avisos.push(...noAdmitidos(`${tt0}: Subfase «${m}»`, s, 'subfase'));
            avisos.push(...descartes(`${tt0}: Subfase «${m}»`, s, { resp: impEnm, inicio: impFec, fin: impFec }));
            const iniSf = impFec(s.inicio) ?? T(w, 'ini')!, finSf = impFec(s.fin) ?? T(w, 'fin')!;
            if (finSf < iniSf) { avisos.push(`${tit}: Subfase «${m}»: fechas inválidas`); continue; }
            if (iniSf < T(w, 'ini')! || finSf > T(w, 'fin')!) { avisos.push(`${tit}: Subfase «${m}»: debe quedar dentro de ${faseSf} (${fmtFecha(T(w, 'ini'))} → ${fmtFecha(T(w, 'fin'))})`); continue; }
            const ya = subs.findIndex(e => ((impEnm(s.id) ?? '') !== '' && T(e, 'id') === T(s, 'id')) || (T(e, 'fase') === faseSf && norm(T(e, 'nombre')) === norm(m)));
            const sfx = def({ nombre: m, fase: faseSf, inicio: iniSf, fin: finSf, resp: impEnm(s.resp) ?? '', desc: (T(s, 'desc') ?? '').trim() !== '' ? impTxt(s.desc, 500) : undefined });
            if (ya >= 0) avisos.push(`${tit}: Subfase «${m}» repetida en ${faseSf} (se omite)`);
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
          const abiertos = new Set<string>();
          for (const [kr, r] of x.riesgos.entries()) {
            if (!isObj(r) || typeof r.desc !== 'string' || r.desc.trim() === '') {
              if (conDatos(r, 'desc')) avisos.push(`${tt0}: fila ${kr + 1} de riesgos sin descripción (se omite)`);
              continue;
            }
            if (impEnm(r.estado) !== 'Cerrado') {
              if (abiertos.has(norm(r.desc))) { avisos.push(`${tt0}: riesgo «${r.desc.trim().slice(0, 60)}» repetido (se omite)`); continue; }
              abiertos.add(norm(r.desc));
            }
            avisos.push(...noAdmitidos(`${tt0}: riesgo «${r.desc.trim().slice(0, 60)}»`, r, 'riesgo'));
            avisos.push(...descartes(`${tt0}: riesgo «${r.desc.trim().slice(0, 60)}»`, r, { cat: impEnm, dueno: impEnm, estado: impEnm, prob: v => impNum(v, 1, 5), imp: v => impNum(v, 1, 5), fIdent: impFec, fRev: impFec }));
            const rq = def({ desc: impTxt(r.desc, 500), cat: impEnm(r.cat), dueno: impEnm(r.dueno), mit: impTxt(r.mit, 500), estado: impEnm(r.estado), prob: impNum(r.prob, 1, 5), imp: impNum(r.imp, 1, 5), fIdent: impFec(r.fIdent), fRev: impFec(r.fRev) });
            const hid = await siguiente(ctx, 'RSK', 'APIH_Riesgos');
            await escribirFila(ctx, 'APIH_Riesgos', hid, 'p1.' + JSON.stringify(merge({ id: hid, ini: nid, cat: 'Técnico', prob: 3, imp: 3, estado: 'Abierto', dueno: T(n, 'lider') ?? '', fIdent: hoy, fRev: add(hoy, 30), mit: '' }, rq)));
            nr++;
          }
        }
        await bitacora(ctx, nid, 'Cambio', (pr ? 'Propuesta importada: ' : 'Proyecto importado: ') + T(n, 'titulo')
          + (isArr(x.hitos) ? ` (${nh - sNh} hitos${isArr(x.riesgos) ? `, ${nr - sNr} riesgos` : ''})` : ''));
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
  if (simular) ctx.uow.rollback(inicio);
  return { ...res, vistaPrevia: simular };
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
  apih_cargar_lote: cmdEscritura(async (ctx, a) => cargarLote(ctx, a.p_origen ?? null, a.p_ini ?? null, a.p_items, bool(a.p_simular))),
  apih_importar_iniciativas: cmdEscritura(async (ctx, a) => importarIniciativas(ctx, a.p_items, bool(a.p_simular))),
  apih_registrar_consumo: cmdEscritura(async (ctx, a) => registrarConsumo(ctx, a.p_id, a.p_gastado, a.p_nota ?? null, isObj(a.p_antes) ? a.p_antes : undefined)),
  apih_confirmar_consumo: cmdEscritura(async (ctx, a) => confirmarConsumo(ctx, a.p_id, isObj(a.p_antes) ? a.p_antes : undefined)),
};
void num; void vacio; void dia; void arr; void ApihError;
