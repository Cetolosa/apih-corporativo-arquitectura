/* Decisiones, cambios, riesgos y compromisos: apih_guardar_decision, apih_resolver_decision, apih_solicitar_cambio, apih_guardar_cambio, apih_resolver_cambio, apih_guardar_riesgo, apih_guardar_compromiso. */
import { monedaDe } from '../domain/finanzas.js';
import { ApihError, T, arr, deny, err, isObj, merge, noExiste, omit, txt, limpiar, type Obj } from '../lib/j.js';
import { sinCambiosAjenos } from '../domain/concurrencia.js';
import { ISO, add, dia, fechaValida, fmtFecha } from '../lib/fecha.js';
import { Ctx, areaVis, jd } from '../domain/ctx.js';
import { avanceFila, errorMoverFin, moverFinPlan } from '../domain/plan.js';
import { bitacora, conInterno, escribirFila, escribirPlano, exigirCampos, nuevoId, siguiente } from '../domain/pipeline.js';
import { cmdEscritura, bool, strOrNull } from './tipos.js';
import { aprobarPropuesta } from './ciclo.js';

const fechaOk = (s: string | null, campo: string): string => { if (s === null || !fechaValida(s)) err('fecha inválida', campo); return s!; };

export async function guardarDecision(ctx: Ctx, pId: string | null, pDatos: Obj): Promise<Obj> {
  const hoy = await ctx.hoy(), nw = pId == null || pId.trim() === '';
  if ((await ctx.rol()) === null) deny('sin perfil');
  await exigirCampos(ctx, 'APIH_Decisiones', pDatos);
  const maxd = Math.trunc(await ctx.cfgNum('decMaxDias'));
  let x0: Obj = {};
  if (!nw) {
    const r = await ctx.uow.row('APIH_Decisiones', pId!);
    if (!r) noExiste(`la decisión ${pId} no existe`);
    x0 = jd(r) ?? {};
    if (!(await ctx.editaArea(r!.area))) deny('sin permiso sobre el área de la decisión');
  }
  let x = merge(x0, limpiar(pDatos, ['id', 'estado', 'resolucion', 'fResol', 'aplicada', 'escalada', 'area']));
  if (nw) x = merge({ tipo: 'Iniciar', estado: 'Pendiente', resolucion: '', fResol: null, aplicada: false }, x);
  if (txt(x, 'titulo') === null) err('escribe la pregunta o decisión', 'titulo');
  if (!['Iniciar', 'Acelerar', 'Mantener', 'Pausar', 'Cancelar'].includes(T(x, 'tipo') ?? '')) err('tipo de decisión inválido', 'tipo');
  if (txt(x, 'limite') === null) err('la fecha límite es obligatoria', 'limite');
  if (dia(fechaOk(T(x, 'limite'), 'limite')) > dia(hoy) + maxd) err(`el plazo máximo de una decisión es de ${maxd} días`, 'limite');
  if (txt(x, 'ini') === null && !(await ctx.editaArea(null))) deny('sin permiso para registrar sin iniciativa', 'ini');
  if (txt(x, 'ini') !== null) {
    const ir = await ctx.puedeIni(T(x, 'ini')), esProp = ir.lista === 'APIH_Propuestas';
    if (T(x, 'tipo') === 'Iniciar' && !esProp) err('«Iniciar» aplica solo a propuestas', 'tipo');
    if (T(x, 'tipo') === 'Acelerar' && esProp) err('«Acelerar» aplica solo a proyectos', 'tipo');
    x = merge(x, { area: areaVis(ir.area) ?? 'BISE' });
  } else x = merge(omit(x, 'ini'), { area: T(x0, 'area') ?? 'BISE' });
  if (txt(x, 'comite') !== null && !(await ctx.uow.row('APIH_Comites', T(x, 'comite')!))) err('el comité elegido no existe', 'comite');
  const id_ = nw ? await nuevoId(ctx, 'APIH_Decisiones', 'DEC') : pId!;
  await escribirPlano(ctx, 'APIH_Decisiones', id_, x);
  const c0 = txt(x0, 'comite'), c1 = txt(x, 'comite');
  if (c0 !== c1) {
    await conInterno(ctx, async () => {
      for (const r of await ctx.uow.rows('APIH_Comites')) {
        if (r.id !== (c0 ?? '') && r.id !== (c1 ?? '')) continue;
        const c = jd(r); if (!c) continue;
        const nuevas = [...arr(c.decisiones).filter(v => v !== id_), ...(r.id === c1 ? [id_] : [])];
        await escribirFila(ctx, 'APIH_Comites', r.id, 'p1.' + JSON.stringify(merge(c, { decisiones: nuevas })));
      }
    });
  }
  if (nw) await bitacora(ctx, T(x, 'ini'), 'Decisión', `Decisión solicitada (${T(x, 'tipo')}): ${T(x, 'titulo')}`);
  return { id: id_ };
}

export async function resolverDecision(ctx: Ctx, id: string, estado: string, resolucion = '', fecha: string | null = null, aplicar = true): Promise<Obj> {
  const per = await ctx.perfil();
  if (!per) deny('sin perfil');
  if (!(per!.rol === 'admin' || (per!.rol === 'editor' && per!.gobierna))) deny('solo Administra o Responsable con gobierno resuelven decisiones');
  if (!['Aprobada', 'Rechazada', 'Diferida'].includes(estado)) err(`resultado inválido (${estado})`);
  const hoy = ctx.hoyReal, res = (resolucion ?? '').toString().trim();
  if (fecha !== null) fechaOk(fecha, 'fecha');
  const r = await ctx.uow.row('APIH_Decisiones', id);
  if (!r) noExiste(`la decisión ${id} no existe`);
  if (!(await ctx.editaArea(r!.area))) deny('sin permiso sobre el área de la decisión');
  let x = jd(r)!;
  if ((T(x, 'estado') ?? '') !== 'Pendiente') err(`la decisión no está Pendiente (estado: ${T(x, 'estado') ?? '—'})`);
  return conInterno(ctx, async () => {
    if (estado === 'Diferida') {
      const l0 = txt(x, 'limite'), lim = add(l0 !== null && dia(fechaOk(l0, 'limite')) > dia(hoy) ? l0 : hoy, 14);
      x = merge(x, { limite: lim, resolucion: res });
      await escribirFila(ctx, 'APIH_Decisiones', id, 'p1.' + JSON.stringify(x));
      await bitacora(ctx, T(x, 'ini'), 'Decisión', 'Decisión diferida: ' + (T(x, 'titulo') ?? ''), 'Nueva fecha ' + lim);
      return { estado: 'Diferida', aplicada: false, limite: lim };
    }
    x = merge(x, { estado, resolucion: res, fResol: fecha ?? hoy, aplicada: false });
    await escribirFila(ctx, 'APIH_Decisiones', id, 'p1.' + JSON.stringify(x));
    let aplicada = false, aviso: string | undefined, nuevo: string | undefined;
    if (estado === 'Aprobada' && aplicar && (T(x, 'ini') ?? '') !== '') {
      const ir = await ctx.ini(T(x, 'ini')!);
      if (ir) {
        let i = jd(ir)!;
        const esProp = ir.lista === 'APIH_Propuestas', est = T(i, 'estado') ?? '';
        const hecho = (esProp && ['Aprobada', 'Rechazada', 'Retirada'].includes(est)) || (!esProp && ['Finalizado', 'Cancelado'].includes(est));
        const mot = res !== '' ? res : 'Decisión de comité ' + (T(x, 'comite') ?? '');
        if (!(await ctx.editaArea(ir.area))) deny('sin permiso sobre el área de la iniciativa');
        const tipo = T(x, 'tipo');
        if (tipo === 'Iniciar' && esProp && !hecho) {
          const mark = ctx.uow.mark();
          try { nuevo = await aprobarPropuesta(ctx, ir.id, mot, false); aplicada = true; }
          catch (e) {
            if (!(e instanceof ApihError)) throw e;
            ctx.uow.rollback(mark); ctx.invalidarCfg();
            aviso = 'No se crea el proyecto. ' + e.detalle;
          }
          ctx.interno = true;
          i = jd(await ctx.uow.row(ir.lista, ir.id))!;
        } else if (tipo === 'Acelerar' && !esProp) {
          i = merge(i, { prioridad: 'Alta' });
          if (T(i, 'estado') === 'Pausado') i = merge(i, { estado: 'En curso', estadoMotivo: '', estadoRev: null });
          aplicada = true;
        } else if (tipo === 'Pausar' && !hecho) {
          i = merge(i, { estado: esProp ? 'En espera' : 'Pausado', estadoMotivo: mot, estadoRev: add(hoy, 30) }); aplicada = true;
        } else if (tipo === 'Cancelar' && !hecho) {
          i = merge(i, { estado: esProp ? 'Rechazada' : 'Cancelado', estadoMotivo: mot, estadoRev: null }); aplicada = true;
        } else if ((tipo === 'Pausar' || tipo === 'Cancelar') && hecho) aviso = 'El proyecto ya está cerrado: no se aplica el efecto';
        i = merge(i, { actualizada: hoy });
        await escribirFila(ctx, ir.lista, ir.id, 'p1.' + JSON.stringify(i));
      }
    }
    if (aplicada) { x = merge(x, { aplicada: true }); await escribirFila(ctx, 'APIH_Decisiones', id, 'p1.' + JSON.stringify(x)); }
    await bitacora(ctx, T(x, 'ini'), 'Decisión', `${T(x, 'tipo')} · ${estado}: ${T(x, 'titulo') ?? ''}${res !== '' ? ' — ' + res : ''}`, aplicada ? 'Efecto aplicado' : null);
    const out: Obj = { estado, aplicada };
    if (nuevo !== undefined) out.proyecto = nuevo;
    if (aviso !== undefined) out.aviso = aviso;
    return out;
  });
}

/** Regla única de una solicitud de cambio, al registrarla y al editarla */
function validarTextoCambio(tipo: string, desc: string, motivo: string, fnue: string | null, pnue: number): void {
  if (!['Alcance', 'Fecha', 'Presupuesto', 'Recursos', 'Otro'].includes(tipo)) err(`tipo de cambio inválido (${tipo})`, 'tipo');
  if (desc.trim() === '') err('indica qué cambia', 'desc');
  if (motivo.trim() === '') err('indica por qué (motivo)', 'motivo');
  if (!(pnue >= 0)) err('el presupuesto no puede ser negativo', 'pNue');
  if (fnue !== null) fechaOk(fnue, 'fNue');
}
async function iniDeCambio(ctx: Ctx, pIni: string) {
  const ir = await ctx.ini(pIni);
  if (!ir) noExiste(`la iniciativa ${pIni} no existe`, 'ini');
  if (!(await ctx.editaArea(ir!.area))) deny('sin permiso sobre el área de la iniciativa');
  return ir!;
}
async function validarEfectoCambio(ctx: Ctx, lista: string, i: Obj, fnue: string | null, pnue: number): Promise<void> {
  if (fnue === null) return;
  if (fnue === txt({ x: T(i, 'finPlan') }, 'x') && pnue === 0) err('la nueva fecha es igual a la actual', 'fNue');
  if ((T(i, 'inicioPlan') ?? '') !== '' && fnue < T(i, 'inicioPlan')!) err(`la nueva fecha de fin no puede ser anterior al inicio plan (${T(i, 'inicioPlan')})`, 'fNue');
  if (lista === 'APIH_Proyectos') { const e = errorMoverFin(i, fnue, await ctx.fases(false)); if (e !== '') err(e, 'fNue'); }
}

/** apih_guardar_cambio: edita una solicitud pendiente. La referencia (fAnt/pAnt) solo se vuelve a tomar si cambia lo que se propone */
export async function guardarCambio(ctx: Ctx, id: string, pDatos: Obj): Promise<Obj> {
  if (!(await ctx.perfil())) deny('sin perfil');
  const r = await ctx.uow.row('APIH_Cambios', id);
  if (!r) noExiste(`el cambio ${id} no existe`);
  if (!(await ctx.editaArea(r!.area))) deny('sin permiso sobre el área de la solicitud');
  const c0 = jd(r)!;
  if (T(c0, 'estado') !== 'Solicitado') err(`una solicitud de cambio ya resuelta no se edita (${T(c0, 'estado')})`, 'estado');
  await exigirCampos(ctx, 'APIH_Cambios', pDatos);
  const d: Obj = {};
  for (const k of ['ini', 'tipo', 'desc', 'motivo', 'impacto', 'fNue', 'pNue']) if (k in pDatos) d[k] = pDatos[k];
  const montos = await ctx.veMontos();
  if (!montos && 'pNue' in d) { if (Number(d.pNue || 0) !== 0) deny('sin permiso para proponer montos', 'pNue'); delete d.pNue; }   // no ve el monto: se conserva
  for (const k of ['desc', 'motivo']) if (k in d) d[k] = String(d[k] ?? '').trim();
  if ('impacto' in d) d.impacto = String(d.impacto ?? '');
  if ('fNue' in d) d.fNue = txt(d, 'fNue');
  if ('pNue' in d) d.pNue = Number(d.pNue || 0);
  let c = merge(c0, d);
  const fnue = txt(c, 'fNue'), pnue = Number(c.pNue) || 0;
  validarTextoCambio(T(c, 'tipo') ?? '', T(c, 'desc') ?? '', T(c, 'motivo') ?? '', fnue, pnue);
  const ir = await iniDeCambio(ctx, T(c, 'ini') ?? ''), i = jd(ir)!;
  const otraIni = T(c, 'ini') !== T(c0, 'ini'), otraFecha = otraIni || fnue !== txt(c0, 'fNue'), otroMonto = otraIni || pnue !== (Number(c0.pNue) || 0);
  if (otraFecha || otroMonto) await validarEfectoCambio(ctx, ir.lista, i, fnue, pnue);
  if (otraFecha) c = merge(c, { fAnt: txt({ x: T(i, 'finPlan') }, 'x') });
  if (otroMonto) c = merge(c, { pAnt: Number(T(i, 'presupuesto')) || 0 });
  // el monto queda en la moneda en que se escribió: nunca se reetiqueta un número de otra moneda
  if (otraIni && pnue > 0 && pnue === (Number(c0.pNue) || 0)) {
    const antes = c0.moneda ? String(c0.moneda) : monedaDe(jd((await ctx.ini(String(c0.ini ?? '')))) ?? i);
    if (antes !== monedaDe(i)) err(`el presupuesto se pidió en ${antes} y esa iniciativa está en ${monedaDe(i)}: ingresa el monto en ${monedaDe(i)}`, 'pNue');
  }
  if (otroMonto) c = merge(c, { moneda: monedaDe(i) });
  return conInterno(ctx, async () => {
    await escribirFila(ctx, 'APIH_Cambios', id, 'p1.' + JSON.stringify(c));
    await bitacora(ctx, T(c, 'ini'), 'Cambio', `Solicitud de cambio ${id} editada (${T(c, 'tipo')}): ${T(c, 'desc')}`);
    return { id };
  });
}

export async function solicitarCambio(ctx: Ctx, a: Obj): Promise<Obj> {
  const per = await ctx.perfil();
  if (!per) deny('sin perfil');
  const hoy = ctx.hoyReal, pIni = String(a.p_ini ?? ''), tipo = String(a.p_tipo ?? ''), desc = (a.p_desc ?? '').toString(), motivo = (a.p_motivo ?? '').toString();
  const impacto = (a.p_impacto ?? '').toString(), fnue = strOrNull(a.p_fnue), pnue = a.p_pnue == null || a.p_pnue === '' ? 0 : Number(a.p_pnue);
  validarTextoCambio(tipo, desc, motivo, fnue, pnue);
  const ir = await iniDeCambio(ctx, pIni);
  if (pnue > 0 && !(await ctx.veMontos())) deny('sin permiso para proponer montos', 'pNue');
  const i = jd(ir)!, fant = txt({ x: T(i, 'finPlan') }, 'x');
  await validarEfectoCambio(ctx, ir.lista, i, fnue, pnue);
  return conInterno(ctx, async () => {
    const id = await siguiente(ctx, 'CHG', 'APIH_Cambios');
    const c = { id, ini: pIni, tipo, desc: desc.trim(), motivo: motivo.trim(), impacto, fNue: fnue, pNue: pnue, moneda: monedaDe(i), solicita: (per!.nombre ?? null) ?? per!.email, fAnt: fant, pAnt: Number(T(i, 'presupuesto')) || 0, estado: 'Solicitado', aprobador: '', fDec: null, nota: '', creada: hoy };
    await escribirFila(ctx, 'APIH_Cambios', id, 'p1.' + JSON.stringify(c));
    const efecto: string[] = [];
    if (fnue !== null) efecto.push(`Fin plan ${fant ?? '—'} → ${fnue}`);
    if (pnue > 0) efecto.push('Cambio de presupuesto');
    await bitacora(ctx, pIni, 'Cambio', `Solicitud de cambio ${id} (${tipo}): ${desc.trim()}. ${efecto.length ? efecto.join(' · ') : 'Sin efecto en fecha ni presupuesto'}`);
    return { id };
  });
}

export async function resolverCambio(ctx: Ctx, id: string, estado: string, pNota = ''): Promise<Obj> {
  const per = await ctx.perfil();
  if (!per) deny('sin perfil');
  const hoy = ctx.hoyReal, ap = estado === 'Aprobado', nota = (pNota ?? '').toString().trim();
  if (!['Aprobado', 'Rechazado'].includes(estado)) err(`resultado inválido (${estado})`);
  if (!ap && nota === '') err('indica el motivo del rechazo', 'nota');
  const r = await ctx.uow.row('APIH_Cambios', id);
  if (!r) noExiste(`el cambio ${id} no existe`);
  let c = jd(r)!;
  if (T(c, 'estado') !== 'Solicitado') err(`el cambio ya fue resuelto (${T(c, 'estado')})`);
  const ir = await ctx.ini(T(c, 'ini') ?? '');
  if (!ir) noExiste('la iniciativa del cambio no existe');
  let i = jd(ir)!;
  const sp = txt(i, 'sponsor'), esSponsor = sp !== null && [per!.nombre ?? '', per!.email].includes(T(i, 'sponsor')!);
  if (!(per!.rol === 'admin' || (per!.rol === 'editor' && per!.gobierna) || esSponsor)) deny('solo el sponsor, Responsable o Administra resuelven cambios');
  if (!(await ctx.editaArea(ir!.area))) deny('sin permiso sobre el área de la iniciativa');
  const pNue = Number(T(c, 'pNue')) || 0;
  if (ap && pNue > 0 && !(await ctx.veMontos())) deny('aprobar un cambio de presupuesto requiere permiso de montos', 'pNue');
  if (ap && pNue > 0 && T(c, 'moneda') && T(c, 'moneda') !== monedaDe(i))
    err(`el presupuesto se pidió en ${T(c, 'moneda')} y la iniciativa hoy está en ${monedaDe(i)}; rechaza la solicitud y pide una nueva`, 'pNue');
  if (ap) {
    // la solicitud se evaluó contra fAnt/pAnt: si la referencia cambió, hay que reevaluarla
    const cambiados: string[] = [];
    if (txt(c, 'fNue') !== null && c.fAnt !== undefined && txt(c, 'fAnt') !== txt(i, 'finPlan')) cambiados.push(`el fin plan era ${fmtFecha(txt(c, 'fAnt')) || '—'} y hoy es ${fmtFecha(txt(i, 'finPlan')) || '—'} (se propone ${fmtFecha(T(c, 'fNue'))})`);
    if (pNue > 0 && c.pAnt !== undefined && (Number(T(c, 'pAnt')) || 0) !== (Number(T(i, 'presupuesto')) || 0)) cambiados.push(`el presupuesto era ${Number(T(c, 'pAnt')) || 0} y hoy es ${Number(T(i, 'presupuesto')) || 0} (se propone ${pNue})`);
    if (cambiados.length) err(`la referencia cambió desde que se solicitó: ${cambiados.join('; ')}. Rechaza esta solicitud y registra una nueva para reevaluarla`, 'estado');
  }
  return conInterno(ctx, async () => {
    c = merge(c, { estado, aprobador: (per!.nombre ?? null) ?? per!.email, nota, fDec: hoy });
    await escribirFila(ctx, 'APIH_Cambios', id, 'p1.' + JSON.stringify(c));
    if (ap) {
      if (txt(c, 'fNue') !== null) {
        if (ir!.lista === 'APIH_Proyectos') { const e = errorMoverFin(i, T(c, 'fNue')!, await ctx.fases(false)); if (e !== '') err(e, 'fNue'); }
        i = moverFinPlan(i, T(c, 'fNue')!, await ctx.fases(ir!.lista === 'APIH_Propuestas'));
        if (txt(i, 'finEst') === null || T(i, 'finEst')! < T(c, 'fNue')!) i = merge(i, { finEst: T(c, 'fNue') });
      }
      if (pNue > 0) i = merge(i, { presupuesto: pNue });
      i = merge(i, { actualizada: hoy });
      if (ir!.lista === 'APIH_Proyectos') i = await avanceFila(ctx, i, ir!.id, hoy);
      await escribirFila(ctx, ir!.lista, ir!.id, 'p1.' + JSON.stringify(i));
    }
    await bitacora(ctx, T(c, 'ini'), 'Decisión', `Cambio ${id} ${ap ? 'aprobado' : 'rechazado'} por ${T(c, 'aprobador')}${nota !== '' ? ': ' + nota : ''}`, !ap ? null : txt(c, 'fNue') !== null || pNue > 0 ? `Actualizado el ${[txt(c, 'fNue') !== null ? 'fin plan' : '', pNue > 0 ? 'presupuesto' : ''].filter(Boolean).join(' y el ')} vigente; la línea base no se modifica` : 'Sin efecto en fecha ni presupuesto; la línea base no se modifica');
    return { estado, aplicado: ap };
  });
}

export async function guardarRiesgo(ctx: Ctx, pId: string | null, pDatos: Obj): Promise<Obj> {
  await exigirCampos(ctx, 'APIH_Riesgos', pDatos);
  const nw = pId == null || pId.trim() === '';
  let x0: Obj = {}, e0 = 0;
  if (!nw) {
    const r = await ctx.uow.row('APIH_Riesgos', pId!);
    if (!r) noExiste(`el riesgo ${pId} no existe`);
    x0 = jd(r) ?? {};
    await ctx.puedeIni(T(x0, 'ini'));
    e0 = (Number(T(x0, 'prob')) || 0) * (Number(T(x0, 'imp')) || 0);
  }
  let x = merge(x0, limpiar(pDatos, ['id']));
  if (nw) x = merge({ cat: 'Técnico', prob: 3, imp: 3, estado: 'Abierto', fIdent: await ctx.hoy(), mit: '' }, x);
  const ir = await ctx.puedeIni(T(x, 'ini'));
  if (txt(x, 'desc') === null) err('describe el riesgo', 'desc');
  for (const k of ['prob', 'imp']) {
    if (!/^\d+$/.test(T(x, k) ?? '')) err(`${k} debe ser un número de 1 a 5`, k);
    x = merge(x, { [k]: Number.parseInt(T(x, k)!, 10) });
  }
  if (!['Abierto', 'En mitigación', 'Materializado', 'Cerrado'].includes(T(x, 'estado') ?? '')) err('estado de riesgo inválido', 'estado');
  if (!['Técnico', 'Alcance', 'Recursos', 'Proveedor', 'Cronograma', 'Financiero', 'Regulatorio', 'Otro'].includes(T(x, 'cat') ?? '')) err('categoría de riesgo inválida', 'cat');
  const e1 = Number(T(x, 'prob')) * Number(T(x, 'imp')), umb = await ctx.umbral(jd(ir)!, 'umbralCritico');
  const crit = T(x, 'estado') !== 'Cerrado' && e1 >= umb;
  if (crit && txt(x, 'mit') === null) err(`un riesgo crítico (exposición ${e1} ≥ ${umb}) requiere plan de mitigación`, 'mit');
  const id_ = nw ? await nuevoId(ctx, 'APIH_Riesgos', 'RSK') : pId!;
  await escribirPlano(ctx, 'APIH_Riesgos', id_, x);
  await bitacora(ctx, T(x, 'ini'), 'Riesgo', nw ? `Riesgo identificado: ${T(x, 'desc')}` : `Riesgo actualizado: ${T(x, 'desc')} (${T(x, 'estado')})`, nw ? `Exposición ${e1}` : `Exposición ${e0} → ${e1}`);
  return { id: id_, critico: crit };
}

export async function guardarCompromiso(ctx: Ctx, pId: string | null, pDatos: Obj): Promise<Obj> {
  const hoy = await ctx.hoy(), nw = pId == null || pId.trim() === '';
  if ((await ctx.rol()) === null) deny('sin perfil');
  await exigirCampos(ctx, 'APIH_Compromisos', pDatos);
  let x0: Obj = {};
  if (!nw) {
    const r = await ctx.uow.row('APIH_Compromisos', pId!);
    if (!r) noExiste(`el compromiso ${pId} no existe`);
    x0 = jd(r) ?? {};
    if (!(await ctx.editaArea(r!.area))) deny('sin permiso sobre el área del compromiso');
  }
  let x = merge(x0, limpiar(pDatos, ['id', 'fechaReal', 'creada', 'area']));
  if (nw) x = merge({ estado: 'Abierto', fechaReal: null, creada: hoy, origen: txt(pDatos, 'origen') ?? 'manual' }, omit(x, 'estado', 'origen'));
  if (txt(x, 'texto') === null) err('describe qué se comprometió', 'texto');
  if (txt(x, 'resp') === null) err('indica quién es el responsable', 'resp');
  if (txt(x, 'limite') === null) err('la fecha comprometida es obligatoria', 'limite');
  if (!ISO.test(T(x, 'limite') ?? '')) err('fecha comprometida inválida', 'limite');
  if (!['Abierto', 'Cumplido', 'Cancelado'].includes(T(x, 'estado') ?? '')) err('estado inválido', 'estado');
  x = merge(x, { ini: txt(x, 'ini') });
  if (txt(x, 'ini') === null && !(await ctx.editaArea(null))) deny('sin permiso para registrar sin iniciativa', 'ini');
  if (T(x, 'ini') !== null) await ctx.puedeIni(T(x, 'ini'));
  if (!nw && T(x, 'estado') !== T(x0, 'estado')) x = merge(x, { fechaReal: T(x, 'estado') === 'Cumplido' ? hoy : null });
  const id_ = nw ? await nuevoId(ctx, 'APIH_Compromisos', 'ACU') : pId!;
  await escribirPlano(ctx, 'APIH_Compromisos', id_, x);
  if (nw) await bitacora(ctx, T(x, 'ini'), 'Cambio', `Compromiso registrado: ${T(x, 'texto')} — ${T(x, 'resp')}, ${fmtFecha(T(x, 'limite'))}`);
  else if (T(x, 'estado') !== T(x0, 'estado')) await bitacora(ctx, T(x, 'ini'), 'Cambio', `Compromiso ${id_} → ${T(x, 'estado')}: ${T(x, 'texto')}`);
  return { id: id_ };
}

/** quien no ve montos no envía ni compara el monto propuesto */
async function cambioSinAjenos(ctx: Ctx, id: unknown, antes: unknown, datos: unknown): Promise<void> {
  if (!isObj(datos)) return;
  await sinCambiosAjenos(ctx, 'APIH_Cambios', { p_id: id, p_antes: antes, p_datos: (await ctx.veMontos()) ? datos : omit(datos, 'pNue') });
}

export const gestion = {
  apih_guardar_decision: cmdEscritura(async (ctx, a) => { await sinCambiosAjenos(ctx, 'APIH_Decisiones', a); return guardarDecision(ctx, a.p_id ?? null, isObj(a.p_datos) ? a.p_datos : {}); }),
  apih_resolver_decision: cmdEscritura(async (ctx, a) => resolverDecision(ctx, a.p_id, a.p_estado, a.p_resolucion ?? '', strOrNull(a.p_fecha), a.p_aplicar === undefined ? true : bool(a.p_aplicar))),
  apih_solicitar_cambio: cmdEscritura(async (ctx, a) => solicitarCambio(ctx, a)),
  apih_guardar_cambio: cmdEscritura(async (ctx, a) => { await cambioSinAjenos(ctx, a.p_id, a.p_antes, a.p_datos); return guardarCambio(ctx, String(a.p_id ?? ''), isObj(a.p_datos) ? a.p_datos : {}); }),
  apih_resolver_cambio: cmdEscritura(async (ctx, a) => { await cambioSinAjenos(ctx, a.p_id, a.p_antes, a.p_antes); return resolverCambio(ctx, a.p_id, a.p_estado, a.p_nota ?? ''); }),   // no se resuelve algo distinto de lo que se veía
  apih_guardar_riesgo: cmdEscritura(async (ctx, a) => { await sinCambiosAjenos(ctx, 'APIH_Riesgos', a); return guardarRiesgo(ctx, a.p_id ?? null, isObj(a.p_datos) ? a.p_datos : {}); }),
  apih_guardar_compromiso: cmdEscritura(async (ctx, a) => { await sinCambiosAjenos(ctx, 'APIH_Compromisos', a); return guardarCompromiso(ctx, a.p_id ?? null, isObj(a.p_datos) ? a.p_datos : {}); }),
};
