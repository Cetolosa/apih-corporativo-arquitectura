/* Alta/edición/baja de iniciativas y registros asociados: apih_guardar_iniciativa, apih_eliminar_iniciativa, apih_eliminar, documentos y comentarios. */
import { T, arr, deny, err, isArr, isObj, jeq, merge, noExiste, norm, omit, txt, limpiar, has, distinct, type Obj } from '../lib/j.js';
import { sinCambiosAjenos } from '../domain/concurrencia.js';
import { ISO, fechaValida, fechaDe, horaChile, hoyChile } from '../lib/fecha.js';
import { Ctx, areas, areaVis, jd } from '../domain/ctx.js';
import { setRangoPlan } from '../domain/plan.js';
import { bitacora, borrarFilaCmd, conInterno, escribirFila, escribirPlano, exigirCampos, nuevoId } from '../domain/pipeline.js';
import { cmdEscritura, bool } from './tipos.js';
import { plantillaHitos } from './hitos.js';
import { randomBytes } from 'node:crypto';

/** apih_ciclo_deps: ¿las dependencias propuestas para `id` crean un ciclo? */
export async function cicloDeps(ctx: Ctx, id: string, deps: any[]): Promise<boolean> {
  const g = new Map<string, string[]>();
  for (const l of ['APIH_Proyectos', 'APIH_Propuestas']) for (const r of await ctx.uow.rows(l)) {
    if (r.id === id) continue;
    const j = jd(r);
    g.set(r.id, (isArr(j?.deps) ? j!.deps : []).map((d: any) => String(d)));
  }
  g.set(id, arr(deps).map(d => String(d)));
  const vis = new Set<string>(), pila = [...(g.get(id) ?? [])];
  while (pila.length) {
    const n = pila.pop()!;
    if (n === id) return true;
    if (vis.has(n)) continue;
    vis.add(n);
    pila.push(...(g.get(n) ?? []));
  }
  return false;
}

export async function guardarIniciativa(ctx: Ctx, pId: string | null, pTipo: string | null, pDatos: Obj): Promise<Obj> {
  const hoy = await ctx.hoy(), nw = pId == null || pId.trim() === '';
  if ((await ctx.rol()) === null) deny('sin perfil');
  let i0: Obj = {}, esProp: boolean, r: any = null;
  if (nw) {
    if (!['Proyecto', 'Propuesta'].includes(pTipo ?? '')) err(`tipo de iniciativa inválido (${pTipo})`);
    esProp = pTipo === 'Propuesta';
  } else {
    r = await ctx.ini(pId!);
    if (!r) noExiste(`la iniciativa ${pId} no existe`);
    if (!(await ctx.editaArea(r.area))) deny('sin permiso sobre el área de la iniciativa');
    i0 = jd(r) ?? {}; esProp = r.lista === 'APIH_Propuestas';
  }
  const lst = esProp ? 'APIH_Propuestas' : 'APIH_Proyectos';
  await exigirCampos(ctx, lst, pDatos, esProp ? ['areaArr', 'sE', 'sV', 'sF', 'sR'] : ['areaArr']);   // sE…sR: el puntaje del formulario, que abajo pasa a «score»
  let d = limpiar(pDatos, ['id', 'tipo', 'fase', 'estado', 'estadoMotivo', 'estadoRev', 'faseDesde', 'proyecto', 'propuestaOrigen', 'avance', 'avanceCalc', 'hist', 'fasesFechas', 'michelin', 'base', 'baseHist', 'escalada', 'snapFase', 'creada', 'actualizada', 'ultimoInforme', 'est', 'origen', 'legacy', 'areaArr', 'sE', 'sV', 'sF', 'sR', 'score',
    'prioritaria', 'atencion', 'ruta']);   // hoja de ruta: solo apih_hoja_ruta_guardar
  let area: string | null;
  if (isArr(pDatos.areaArr) && pDatos.areaArr.length > 0) {
    const a = pDatos.areaArr.map((x: any) => String(x).trim()).filter((x: string) => x !== '');
    area = a.length ? a.join(',') : null;
  } else area = txt(pDatos, 'area') ?? txt(i0, 'area');
  d = merge(d, { area: area ?? 'BISE' });
  const okArea = (await ctx.editaArea(T(d, 'area'))) || (!nw && JSON.stringify(areas(T(d, 'area'))) === JSON.stringify(areas(areaVis(r.area))));
  if (!okArea) deny('sin permiso sobre el área elegida', 'areaArr');
  if (!nw && areas(T(d, 'area')).includes('Transversal') && !areas(r.area).includes('Transversal') && !(await ctx.gobierna()))
    deny('solo el PMO (Administra o Responsable) puede pasar una iniciativa a Transversal', 'areaArr');
  if (esProp && ['sE', 'sV', 'sF', 'sR'].some(k => has(pDatos, k))) {
    for (const k of ['sE', 'sV', 'sF', 'sR']) { const v = T(pDatos, k); if (v !== null && !/^[1-5]$/.test(v)) err('el puntaje va de 1 a 5', k); }
    const n = (k: string) => (T(pDatos, k) === null ? null : Number(T(pDatos, k)));
    d = merge(d, { score: { estrategia: n('sE'), valor: n('sV'), esfuerzo: n('sF'), riesgo: n('sR') } });
  }
  for (const k of ['presupuesto', 'gastado', 'beneficio', 'ahorroReal']) {
    if (has(d, k)) {
      if ((T(d, k) ?? '') === '') d = omit(d, k);
      else if (!/^\d+(\.\d+)?$/.test(T(d, k)!)) err('los montos deben ser números no negativos', k);
      else d = merge(d, { [k]: Number(T(d, k)) });
    }
  }
  // sin permiso de montos no se escriben ni se comparan
  if (!(await ctx.veMontos())) d = omit(d, 'presupuesto', 'gastado', 'beneficio', 'ahorroReal');
  if (!esProp && has(d, 'avanceManual')) {
    if ((T(d, 'avanceManual') ?? '') === '') d = merge(d, { avanceManual: null });
    else if (!/^\d+(\.\d+)?$/.test(T(d, 'avanceManual')!) || Number(T(d, 'avanceManual')) > 100) err('el ajuste de avance debe estar entre 0 y 100', 'avanceManual');
    else d = merge(d, { avanceManual: Math.round(Number(T(d, 'avanceManual'))) });
  } else if (esProp) d = omit(d, 'avanceManual');
  let i = merge(i0, d);
  if (txt(i, 'titulo') === null) err('el título es obligatorio', 'titulo');
  if (txt(i, 'lider') === null) err('indica el líder o responsable', 'lider');
  if (nw && !esProp && txt(i, 'motivoAlta') === null) err('indica el motivo de la creación directa (sin propuesta previa)', 'motivoAlta');
  if (txt(i, 'inicioPlan') !== null && txt(i, 'finPlan') !== null) {
    if (!fechaValida(T(i, 'finPlan')!) || !fechaValida(T(i, 'inicioPlan')!)) err('fecha inválida', 'finPlan');
    if (T(i, 'finPlan')! < T(i, 'inicioPlan')!) err('el fin plan no puede ser anterior al inicio', 'finPlan');
  }
  if (isArr(i.deps)) {
    for (const x of i.deps) { const dep = String(x); if (dep === (pId ?? '') || !(await ctx.ini(dep))) err('una dependencia no existe o es la misma iniciativa', 'deps'); }
    if (!nw && (await cicloDeps(ctx, pId!, i.deps))) err('las dependencias generan un ciclo', 'deps');
  } else i = merge(i, { deps: [] });
  i = merge(i, { finEst: esProp ? null : i.finEst !== undefined ? i.finEst : i.finPlan === undefined ? null : i.finPlan, actualizada: hoy });
  if (!nw && !esProp && (distinctT(T(i, 'inicioPlan'), T(i0, 'inicioPlan')) || distinctT(T(i, 'finPlan'), T(i0, 'finPlan'))))
    i = setRangoPlan(i, T(i, 'inicioPlan') ?? '', T(i, 'finPlan') ?? '', await ctx.fases(false));
  let id_: string; const diffs: string[] = [];
  if (nw) {
    const fs = await ctx.fases(esProp);
    i = merge({
      tipo: esProp ? 'Propuesta' : 'Proyecto', legacy: '', creada: hoy, faseDesde: hoy, origen: 'usuario', est: [], hist: [], tags: [], rec: null, folio: '', oc: '', ahorroReal: 0, inicioReal: null,
      estado: esProp ? 'Vigente' : 'En curso', propuestaOrigen: null, estadoMotivo: '', estadoRev: null, rag: 'Verde', prioridad: 'Media', avance: 0, gastado: 0, proyecto: null, fase: fs[0],
    }, i);
    id_ = await nuevoId(ctx, lst, esProp ? 'PROP' : 'PRJ');
  } else {
    id_ = pId!;
    i = merge(i, { est: arr(i0.est).filter(x => String(x) !== 'all' && !distinctJ(i0[String(x)], i[String(x)])) });
    const etq: Record<string, string> = { rag: 'RAG', prioridad: 'Prioridad', lider: 'Líder', finPlan: esProp ? 'Fecha objetivo' : 'Fin plan', finEst: 'Fin estimado', presupuesto: esProp ? 'Costo estimado' : 'Presupuesto' };
    for (const k of ['rag', 'prioridad', 'lider', 'finPlan', 'finEst', 'presupuesto']) if (distinctJ(i0[k], i[k])) diffs.push(`${etq[k]}: ${T(i0, k) ?? '—'} → ${T(i, k) ?? '—'}`);
  }
  await escribirPlano(ctx, lst, id_, i);
  let nh = 0;
  if (txt(i, 'tipoIni') !== null) {
    const sinHitos = !(await ctx.uow.rows('APIH_Hitos')).some(h => { const x = jd(h); return x && T(x, 'ini') === id_; });
    if (nw || (distinctT(T(i0, 'tipoIni'), T(i, 'tipoIni')) && sinHitos)) {
      const base = esProp ? hoy : fechaDe(i, 'inicioPlan') ?? hoy;
      nh = await plantillaHitos(ctx, id_, T(i, 'tipoIni')!, await ctx.fases(esProp), base, T(i, 'lider') ?? '');
    }
  }
  const et = nw ? (nh > 0 ? `[${nh} hitos precargados del tipo «${T(i, 'tipoIni')}»] ` : '') + (esProp ? 'Propuesta creada: ' : 'Proyecto creado directamente: ') + T(i, 'titulo') + (txt(i, 'motivoAlta') !== null ? ' — ' + txt(i, 'motivoAlta') : '')
    : diffs.length > 0 ? 'Actualizada: ' + diffs.join('; ') : 'Ficha actualizada';
  await bitacora(ctx, id_, 'Cambio', et);
  return { id: id_, hitosPlantilla: nh };
}
const distinctT = (a: string | null, b: string | null) => (a === null && b === null ? false : a !== b);
const distinctJ = (a: any, b: any) => (a === undefined && b === undefined ? false : a === undefined || b === undefined ? true : !jeq(a, b));

export async function eliminarIniciativa(ctx: Ctx, id: string): Promise<Obj> {
  if ((await ctx.rol()) === null) deny('sin perfil');
  const r = await ctx.ini(id);
  if (!r) noExiste(`la iniciativa ${id} no existe`);
  if (!(await ctx.editaArea(r!.area))) deny('sin permiso sobre el área de la iniciativa');
  if (!(await ctx.gobierna())) deny('solo el PMO (Administra o Responsable) puede eliminar una iniciativa');
  const x = jd(r) ?? {};
  const abiertas: string[] = [];
  for (const c of await ctx.uow.rows('APIH_Comites')) {
    const j = jd(c);
    for (const a of [...arr(j?.acciones), ...arr(j?.compromisos)])
      if (T(a, 'ini') === id && !['Cerrada', 'Cumplido'].includes(T(a, 'estado') ?? '')) abiertas.push(T(j!, 'nombre') ?? c.id);
  }
  if (abiertas.length > 0) err(`no se puede eliminar: tiene ${abiertas.length} acción(es) o compromiso(s) de comité abiertos (${[...new Set(abiertas)].join(', ')}); ciérralos o quítalos primero`);
  const decs: string[] = [];
  for (const d of await ctx.uow.rows('APIH_Decisiones')) { const j = jd(d); if (j && T(j, 'ini') === id) decs.push(d.id); }
  let n = 0;
  await conInterno(ctx, async () => {
    if (decs.length > 0) for (const c of await ctx.uow.rows('APIH_Comites')) {
      const j = jd(c);
      if (j && isArr(j.decisiones)) { const nd = j.decisiones.filter((v: any) => !decs.includes(String(v))); if (nd.length !== j.decisiones.length) await escribirFila(ctx, 'APIH_Comites', c.id, 'p1.' + JSON.stringify(merge(j, { decisiones: nd }))); }
    }
    for (const l of ['APIH_Proyectos', 'APIH_Propuestas']) for (const o of await ctx.uow.rows(l)) {
      const j = jd(o);
      if (j && isArr(j.deps) && j.deps.some((v: any) => String(v) === id)) await escribirFila(ctx, l, o.id, 'p1.' + JSON.stringify(merge(j, { deps: j.deps.filter((v: any) => String(v) !== id) })));
    }
    for (const l of ['APIH_Hitos', 'APIH_Riesgos', 'APIH_Decisiones', 'APIH_Compromisos', 'APIH_Cambios', 'APIH_Notas', 'APIH_Documentos'])
      for (const o of await ctx.uow.rows(l)) { const j = jd(o); if (j && T(j, 'ini') === id) { await borrarFilaCmd(ctx, l, o.id); n++; } }
    await borrarFilaCmd(ctx, r!.lista, id);
  });
  // la anotación conserva el alcance que tenía la iniciativa: su título no pasa a la bitácora común
  ctx.areaFija = r!.area;
  await bitacora(ctx, id, 'Cambio', `${r!.lista === 'APIH_Propuestas' ? 'Propuesta' : 'Proyecto'} eliminada: ${T(x, 'titulo') ?? id}`, `${n} registro(s) asociados`);
  ctx.areaFija = null;
  return { id, registros: n };
}

export async function eliminar(ctx: Ctx, lista: string, id: string): Promise<Obj> {
  if ((await ctx.rol()) === null) deny('sin perfil');
  if (!['APIH_Hitos', 'APIH_Riesgos', 'APIH_Decisiones', 'APIH_Compromisos', 'APIH_Comites', 'APIH_Cambios'].includes(lista)) deny(`no se puede eliminar en ${lista}`);
  const r = await ctx.uow.row(lista, id);
  if (!r) noExiste(`el registro ${id} no existe`);
  if (lista === 'APIH_Comites') { if (!(await ctx.escribe(lista, id, null))) deny('solo quien gobierna puede gestionar comités'); }
  else if (!(await ctx.editaArea(r!.area))) deny('sin permiso sobre el área del registro');
  const x = jd(r) ?? {};
  if (lista === 'APIH_Cambios' && (T(x, 'estado') ?? '') !== 'Solicitado') err('una solicitud de cambio ya resuelta no se elimina');
  await conInterno(ctx, async () => {
    if (lista === 'APIH_Decisiones') {
      for (const c of await ctx.uow.rows('APIH_Comites')) { const j = jd(c); if (j && isArr(j.decisiones) && j.decisiones.some((v: any) => String(v) === id)) await escribirFila(ctx, 'APIH_Comites', c.id, 'p1.' + JSON.stringify(merge(j, { decisiones: j.decisiones.filter((v: any) => String(v) !== id) }))); }
    } else if (lista === 'APIH_Comites') {
      for (const d of await ctx.uow.rows('APIH_Decisiones')) { const j = jd(d); if (j && T(j, 'comite') === id) await escribirFila(ctx, 'APIH_Decisiones', d.id, 'p1.' + JSON.stringify(omit(j, 'comite'))); }
    }
  });
  await borrarFilaCmd(ctx, lista, id, false);
  const t = lista === 'APIH_Hitos' ? 'Hito eliminado: ' + (T(x, 'nombre') ?? id) : lista === 'APIH_Riesgos' ? 'Riesgo eliminado: ' + (T(x, 'desc') ?? id)
    : lista === 'APIH_Compromisos' ? 'Compromiso eliminado: ' + (T(x, 'texto') ?? id) : lista === 'APIH_Comites' ? 'Comité eliminado: ' + (T(x, 'nombre') ?? id)
    : lista === 'APIH_Cambios' ? 'Solicitud de cambio eliminada: ' + id : 'Decisión eliminada: ' + (T(x, 'titulo') ?? id);
  await bitacora(ctx, T(x, 'ini'), lista === 'APIH_Riesgos' ? 'Riesgo' : lista === 'APIH_Decisiones' ? 'Decisión' : 'Cambio', t);
  return { id };
}

const HOST_OK = /(^|\.)(sharepoint\.com|1drv\.ms|onedrive\.live\.com|office\.com|microsoft\.com)$/;
const idCorto = (ctx: Ctx): string => {
  const n = ctx.uow.now(), p = (x: number, w = 2) => String(x).padStart(w, '0');
  return p(n.getUTCFullYear() % 100) + p(n.getUTCMonth() + 1) + p(n.getUTCDate()) + p(n.getUTCHours()) + p(n.getUTCMinutes()) + p(n.getUTCSeconds()) + p(n.getUTCMilliseconds(), 3) + p(Math.floor(Math.random() * 1000), 3);
};

export async function guardarDocumento(ctx: Ctx, pIni: string, pId: string | null, pDatos: Obj): Promise<Obj> {
  if ((await ctx.rol()) === null) deny('sin perfil');
  if (await ctx.soloLectura()) deny('tu rol o el modo solo lectura no permiten editar documentos');
  await exigirCampos(ctx, 'APIH_Documentos', pDatos);
  const nw = pId == null || pId.trim() === '';
  const per = await ctx.uow.perfil(await ctx.email());
  const tt = (k: string) => (T(pDatos, k) ?? '').trim();
  const nm = tt('nombre'), u = tt('url'), tp = txt(pDatos, 'tipo') ?? 'Otro', nt = tt('nota');
  let d: Obj = {}, did: string;
  if (nw) {
    const ir = await ctx.ini(pIni);
    if (!ir || !(await ctx.ve(ir))) err('la iniciativa no existe', 'nombre');
    if (!((await ctx.editaArea(ir!.area)) || (await ctx.gobierna()))) deny('no puedes agregar documentos a esta iniciativa');
  } else {
    const r = await ctx.uow.row('APIH_Documentos', pId!);
    if (!r) noExiste(`el documento ${pId} no existe`);
    d = jd(r) ?? {};
    if (!((T(d, 'correo') ?? '').toLowerCase() === (await ctx.email()) || (await ctx.gobierna()) || per?.rol === 'admin')) deny('solo quien lo agregó o el PMO puede editarlo');
  }
  if (nm === '') err('ponle un nombre al documento', 'nombre');
  if ([...nm].length > 200) err('el nombre admite hasta 200 caracteres', 'nombre');
  if (!['Acta', 'Contrato', 'RFP', 'Especificación', 'Informe', 'Presupuesto', 'Otro'].includes(tp)) err('tipo de documento inválido', 'tipo');
  if ([...nt].length > 1000) err('la nota admite hasta 1000 caracteres', 'nota');
  const host = (/^https:\/\/([^/:?#]+)/.exec(u)?.[1] ?? '').toLowerCase();
  if (host === '' || !HOST_OK.test(host)) err('el vínculo debe ser de OneDrive o SharePoint (https://…sharepoint.com, 1drv.ms)', 'url');
  if (nw) {
    did = 'DOC-' + idCorto(ctx).toUpperCase() + randomBytes(2).toString('hex').slice(0, 3).toUpperCase();
    const n = ctx.uow.now();
    d = { id: did, ini: pIni, autor: per?.nombre ? per.nombre : per?.email, correo: per?.email, ts: (await ctx.hoy()) + 'T' + horaChile(n) };
  } else did = pId!;
  d = merge(d, { nombre: nm, tipo: tp, url: u, nota: nt });
  await escribirPlano(ctx, 'APIH_Documentos', did, d);
  await bitacora(ctx, T(d, 'ini'), 'Cambio', nw ? `Documento agregado: ${nm} (${tp})` : `Documento actualizado: ${nm}`);
  return { id: did };
}
export async function quitarDocumento(ctx: Ctx, id: string): Promise<Obj> {
  if ((await ctx.rol()) === null) deny('sin perfil');
  if (await ctx.soloLectura()) deny('tu rol o el modo solo lectura no permiten editar documentos');
  const per = await ctx.uow.perfil(await ctx.email());
  const r = await ctx.uow.row('APIH_Documentos', id);
  if (!r) noExiste(`el documento ${id} no existe`);
  const d = jd(r) ?? {};
  if (!((T(d, 'correo') ?? '').toLowerCase() === (await ctx.email()) || (await ctx.gobierna()) || per?.rol === 'admin')) deny('solo quien lo agregó o el PMO puede quitarlo');
  await borrarFilaCmd(ctx, 'APIH_Documentos', id, false);
  await bitacora(ctx, T(d, 'ini'), 'Cambio', 'Documento quitado: ' + (T(d, 'nombre') ?? id));
  return { id };
}
export async function comentar(ctx: Ctx, pIni: string | null, pTexto: string, pTema: string | null, enPres: boolean): Promise<Obj> {
  const t = (pTexto ?? '').toString().trim();
  const bid = 'BIT-' + idCorto(ctx) + randomBytes(2).toString('hex').slice(0, 3);
  if (t === '') err('escribe un comentario', 'texto');
  if ([...t].length > 2000) err('el comentario admite hasta 2000 caracteres', 'texto');
  if ((pIni ?? '') !== '') await ctx.puedeIni(pIni);
  else if (!(await ctx.escribe('APIH_Bitacora', 'general', null))) deny('sin permiso para comentar');
  const per = await ctx.uow.perfil(await ctx.email()), n = ctx.uow.now();
  let j: Obj = { id: bid, ts: hoyChile(n) + 'T' + horaChile(n), tipo: 'Comentario', ini: (pIni ?? '') === '' ? null : pIni, autor: (per?.nombre ?? null) ?? per?.email ?? (await ctx.email()), texto: t, meta: null };
  if (txt({ t: pTema }, 't') !== null) j = merge(j, { tema: pTema!.trim() });
  if (!enPres) j = merge(j, { inPres: false });
  await conInterno(ctx, () => escribirPlano(ctx, 'APIH_Bitacora', bid, j));
  return { id: bid };
}

export const iniciativa = {
  apih_guardar_iniciativa: cmdEscritura(async (ctx, a) => { await sinCambiosAjenos(ctx, null, a); return guardarIniciativa(ctx, a.p_id ?? null, a.p_tipo ?? null, isObj(a.p_datos) ? a.p_datos : {}); }),
  apih_eliminar_iniciativa: cmdEscritura(async (ctx, a) => eliminarIniciativa(ctx, a.p_id)),
  apih_eliminar: cmdEscritura(async (ctx, a) => eliminar(ctx, a.p_lista, a.p_id)),
  apih_guardar_documento: cmdEscritura(async (ctx, a) => { await sinCambiosAjenos(ctx, 'APIH_Documentos', a); return guardarDocumento(ctx, a.p_ini, a.p_id ?? null, isObj(a.p_datos) ? a.p_datos : {}); }),
  apih_quitar_documento: cmdEscritura(async (ctx, a) => quitarDocumento(ctx, a.p_id)),
  apih_comentar: cmdEscritura(async (ctx, a) => comentar(ctx, a.p_ini ?? null, a.p_texto, a.p_tema ?? null, a.p_en_pres === undefined || a.p_en_pres === null ? true : bool(a.p_en_pres))),
};
export { norm, distinct, ISO };
