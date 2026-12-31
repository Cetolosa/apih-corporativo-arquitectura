/* apih_hallazgos y apih_hf: reglas PMO, de riesgos y de roadmap sobre el portafolio visible para quien llama. */
import { monedaDe } from '../domain/finanzas.js';
import { T, arr, num, rnd, isArr, isObj, vacio, type Obj } from '../lib/j.js';
import { dia, fd, fechaDe, pct } from '../lib/fecha.js';
import { CFG_DEF, Ctx } from '../domain/ctx.js';
import { vis, en, noEn } from '../domain/lectura.js';
import { fasesActivas, fasesIniciales, puntaje } from './calculos.js';
import { referenciaAvance } from '../domain/resumen.js';
import { capacidadDe } from '../domain/capacidad.js';

/** concatenación SQL: si alguna parte es NULL el resultado es NULL */
export const cat = (...p: (string | number | null | undefined)[]): string | null => (p.some(x => x === null || x === undefined) ? null : p.join(''));
const stripNulls = (v: any): any => (Array.isArray(v) ? v.map(stripNulls) : isObj(v) ? Object.fromEntries(Object.entries(v).filter(([, x]) => x !== null && x !== undefined).map(([k, x]) => [k, stripNulls(x)])) : v);

/** apih_hf: un hallazgo */
export function hf(grupo: string, regla: string, sev: number, ini: string | null, inis: string[] | null, titulo: string | null, detalle: string | null, fx: Obj[], rid: string | null = null): Obj {
  return stripNulls({ grupo, regla, sev, ini: ini === '' ? null : ini, inis: inis ?? [], titulo, detalle, fx, rid });
}
const act = (a: string, id: string, extra: Obj = {}) => ({ a, id, ...extra });
const int = (n: number) => rnd(n);
const FIN = ['Finalizado', 'Cancelado', 'Stand By'];
const trimestre = (f: string) => Math.floor((Number(f.slice(5, 7)) - 1) / 3) + 1;

/** puntaje de las propuestas evaluadas (M: cada iniciativa con su marca _prop) */
export function puntajes(c: Obj, M: Record<string, Obj>, ids: string[], cap: number, capPers: Obj = {}): Obj {
  const pun: Obj = {};
  for (const k of ids) {
    const j = M[k];
    if (j._prop && isObj(j.score)) {
      const nl = ids.filter(q => !M[q]._prop && noEn(T(M[q], 'estado'), ['Finalizado', 'Cancelado', 'Stand By']) && (T(M[q], 'lider') ?? '') !== '' && T(M[q], 'lider') === T(j, 'lider')).length;
      const r = c.ini?.[k]?.roi;
      pun[k] = puntaje(j, r === null || r === undefined ? null : Number(r), nl, capacidadDe(T(j, 'lider'), capPers, cap));
    }
  }
  return pun;
}

/** hito vencido de un proyecto en curso: `hv` son sus vencidos, del más antiguo (bastan los tres primeros) y `nhv` cuántos hay */
export function reglaAtraso(k: string, j: Obj, ci: { desv: number; avance: number; esperado: number; forecast: string | null }, sug: string): Obj {
  const d = ci.desv;
  return hf('PMO', 'Proyecto atrasado', d > 30 ? 3 : 2, k, [k], cat(T(j, 'titulo'), ' está atrasado (+', d, ' d)'),
    cat('Fin plan ', fd(fechaDe(j, 'finPlan')), ', proyectado ', fd(ci.forecast), '. Avance ', pct(ci.avance), ' vs ', pct(ci.esperado), ' esperado.'),
    T(j, 'rag') !== sug ? [{ t: 'Marcar RAG ' + sug, a: 'fxrag', id: k, rag: sug }] : [act('fxacc', k, { t: 'Crear acción de recuperación' })]);
}
export const bajoLineaBase = (spi: number | null, cpi: number | null): boolean => (spi !== null && spi < 0.85) || (cpi !== null && cpi < 0.85);
export function reglaLineaBase(k: string, titulo: string | null, spi: number | null, cpi: number | null, dfin: number | null): Obj {
  return hf('PMO', 'Desempeño vs línea base', (spi !== null && spi < 0.7) || (cpi !== null && cpi < 0.7) ? 3 : 2, k, [k], cat(titulo, ': desempeño bajo la línea base'),
    `SPI ${spi !== null ? spi.toFixed(2) : '—'} · CPI ${cpi !== null ? cpi.toFixed(2) : '—'} · ${dfin !== null && dfin > 0 ? '+' + dfin + ' d' : 'sin atraso'} vs fin base.`,
    [{ t: 'Abrir proyecto', a: 'fxsel', id: k }]);
}
export function reglaSinActualizar(k: string, j: Obj, du: number, thr: number): Obj {
  return hf('PMO', 'Sin actualización', du > thr * 2 ? 2 : 1, k, [k], cat(T(j, 'titulo'), ' sin actualización hace ', du, ' d'),
    cat(vacio(j, 'ultimoInforme') ? 'Sin informes de avance desde ' : 'Último informe de avance: ', fd(referenciaAvance(j)), '. Responsable: ', T(j, 'lider') ?? '', '. Umbral: ', int(thr), ' d.'),
    [{ t: 'Solicitar actualización', a: 'fxnudge', id: k }]);
}
export function reglaPausaVencida(k: string, j: Obj, er: string): Obj {
  return hf('PMO', 'Proyecto atrasado', 1, k, [k], cat(T(j, 'titulo'), ': revisión de “Pausado” vencida (', fd(er), ')'),
    `Motivo: ${(T(j, 'estadoMotivo') ?? '') === '' ? '—' : T(j, 'estadoMotivo')}. Decidir si se reanuda o se cancela.`, [{ t: 'Abrir proyecto', a: 'fxsel', id: k }]);
}
export function reglaDependencia(k: string, j: Obj, dep: string, tituloDep: string | null, why: string[], fc: string | null): Obj {
  return hf('Riesgos', 'Dependencias críticas', why.length > 1 ? 3 : 2, k, [k], cat(T(j, 'titulo'), ' depende de ', tituloDep, ' (', why.join(', '), ')'),
    cat('Fin proyectado de la predecesora: ', fd(fc), '. Un retraso se propaga a ', T(j, 'titulo'), '.'),
    [{ t: 'Registrar riesgo de dependencia', a: 'fxdeprisk', id: k, dep }]);
}
/** el detalle nombra hasta 10 proyectos; `total` cuenta todos */
export const NOMBRADOS = 10;
export function reglaSobrecarga(lider: string, inis: string[], titulos: (string | null)[], cap: number, total = inis.length): Obj {
  return hf('Roadmap', 'Sobrecarga de líder', 2, null, inis, `${lider} lidera ${total} proyectos activos (capacidad ${cap})`,
    titulos.filter(x => x !== null).slice(0, NOMBRADOS).join(' · ') + (total > NOMBRADOS ? ` · y ${total - NOMBRADOS} más` : ''), [{ t: 'Priorizar cierres', a: 'go', v: 'portfolio' }]);
}
/** una predecesora cancelada no cumple la dependencia: se avisa hasta que la sucesora la quite o la cambie */
export function reglaDependenciaCancelada(k: string, j: Obj, dep: string, tituloDep: string | null): Obj {
  return hf('Riesgos', 'Dependencias críticas', 2, k, [k], cat(T(j, 'titulo'), ' depende de ', tituloDep, ', que fue cancelada'),
    cat('La dependencia sigue vigente y ya no se va a cumplir. Revísala en ', T(j, 'titulo'), '.'), [{ t: 'Revisar dependencias', a: 'edit', t2: 'ini', id: k }]);
}
export function reglaSecuencia(k: string, j: Obj, ip: string, tituloDep: string | null, fe: string): Obj {
  return hf('Roadmap', 'Secuencia de dependencias', 2, k, [k], cat(T(j, 'titulo'), ' inicia (', fd(ip), ') antes de que termine ', tituloDep, ' (', fd(fe), ')'),
    'Conflicto de secuencia en el roadmap. Ajusta fechas o rompe la dependencia.', [{ t: 'Editar fechas', a: 'edit', t2: 'ini', id: k }]);
}
/** `null` si el fin proyectado no cae en un trimestre posterior al del plan */
export function reglaDesfase(k: string, j: Obj, fp: string, fc: string): Obj | null {
  const pq = trimestre(fp), fq = trimestre(fc), py = Number(fp.slice(0, 4)), fy = Number(fc.slice(0, 4));
  if (fy * 4 + fq <= py * 4 + pq) return null;
  return hf('Roadmap', 'Desfase de trimestre', 1, k, [k], cat(T(j, 'titulo'), ' se desplaza de Q', pq, ' ', py, ' a Q', fq, ' ', fy),
    `Fin plan ${fd(fp)} → proyectado ${fd(fc)}. Comunica el cambio al comité.`,
    [{ t: 'Crear decisión', a: 'mkdec', id: k, tp: 'Mantener', ti: cat('Reprogramar ', T(j, 'titulo'), ' a Q', fq, ' ', fy), rec: `Pronóstico ${fd(fc)} vs línea base ${fd(fp)}.` }]);
}
export function reglaCandidata(k: string, j: Obj, pt: number, nl: number, cap: number): Obj {
  return hf('Roadmap', 'Candidatos a iniciar', 1, k, [k], cat('Propuesta candidata a iniciar: ', T(j, 'titulo'), ' (puntaje ', pt, ')'),
    cat(T(j, 'lider'), nl < cap ? ` tiene capacidad disponible (${nl}/${cap}).` : ' está al límite de capacidad: considera reasignar.'),
    [{ t: 'Proponer “Iniciar”', a: 'mkdec', id: k, tp: 'Iniciar', ti: cat('Iniciar ', T(j, 'titulo')), rec: `Puntaje de priorización ${pt}; ${nl < cap ? 'hay capacidad' : 'revisar capacidad'}.` }]);
}
const abrirPropuesta = (k: string) => [{ t: 'Abrir propuesta', a: 'fxsel', id: k }];
export function reglaEstancada(k: string, j: Obj, dias: number, amb: number, roj: number): Obj {
  return hf('Roadmap', 'Propuesta estancada', dias > roj ? 2 : 1, k, [k], cat(T(j, 'titulo'), ' lleva ', dias, ' d en la fase ', T(j, 'fase')),
    cat('Umbral ', int(amb), ' d (rojo ', int(roj), ' d). Responsable: ', T(j, 'lider') ?? '', '. Avanzar, poner en espera o retirar.'), abrirPropuesta(k));
}
export function reglaEsperaVencida(k: string, j: Obj, er: string): Obj {
  return hf('Roadmap', 'Propuesta estancada', 1, k, [k], cat(T(j, 'titulo'), ': revisión de “En espera” vencida (', fd(er), ')'),
    `Motivo: ${(T(j, 'estadoMotivo') ?? '') === '' ? '—' : T(j, 'estadoMotivo')}. Decidir si se retoma, se rechaza o se retira.`, abrirPropuesta(k));
}
export function reglaIncompleta(k: string, j: Obj, falta: string[]): Obj {
  return hf('Roadmap', 'Propuesta incompleta', 1, k, [k], cat(T(j, 'titulo'), ': falta ', falta.join(', ')), 'Completa los datos para poder avanzar a la siguiente fase.', abrirPropuesta(k));
}
/** datos que le faltan a una propuesta para avanzar */
export function faltaPropuesta(fase: string | null, x: { sponsor: boolean; bc: boolean; costo: boolean; beneficio: boolean }): string[] {
  const falta = x.sponsor ? ['sponsor'] : [];
  if (en(fase, ['Caso de Negocio', 'Aprobación'])) {
    if (x.bc) falta.push('business case');
    if (x.costo) falta.push('costo estimado');
    if (x.beneficio) falta.push('beneficio estimado');
  }
  return falta;
}
export function reglaPausar(k: string, titulo: string | null): Obj {
  return hf('Roadmap', 'Sobrecarga de líder', 1, k, [k], cat('Considera pausar ', titulo, ' (prioridad baja, líder sobrecargado)'), 'Libera capacidad para proyectos de mayor prioridad.',
    [{ t: 'Proponer “Pausar”', a: 'mkdec', id: k, tp: 'Pausar', ti: cat('Pausar ', titulo), rec: 'Prioridad baja y líder sobre su capacidad.' }]);
}
export function reglaHitoVencido(k: string, titulo: string | null, hv: Obj[], nhv: number, hoy: string): Obj {
  const mx = dia(hoy) - dia(fechaDe(hv[0], 'fecha')!);
  const lista = hv.slice(0, 3).map(h => cat('“', T(h, 'nombre'), '” (', fd(fechaDe(h, 'fecha')), ', hace ', dia(hoy) - dia(fechaDe(h, 'fecha')!), ' d)')).filter(x => x !== null);
  return hf('PMO', 'Hito vencido', mx > 30 || nhv > 2 ? 3 : 2, k, [k], cat(nhv, ' hito(s) vencido(s) en ', titulo),
    lista.length ? lista.join('; ') + (nhv > 3 ? '…' : '') : null,
    [{ t: 'Replanificar primer hito', a: 'fxhito', id: T(hv[0], 'id') }, { t: 'Marcar completado', a: 'fxdone', id: T(hv[0], 'id') }]);
}
const deLaDecision = (j: Obj): [string | null, string[]] => [T(j, 'ini'), (T(j, 'ini') ?? '') !== '' ? [T(j, 'ini')!] : []];
export function reglaDecisionVencida(id: string, j: Obj, d: number): Obj {
  const [ii, inis] = deLaDecision(j);
  return hf('PMO', 'Decisión vencida', 2, ii, inis, `Decisión vencida hace ${d} d: ${T(j, 'titulo') ?? ''}`, `${T(j, 'tipo') ?? ''} · solicitada por ${T(j, 'solicita') ?? ''}. Debe resolverse en comité.`, [{ t: 'Resolver ahora', a: 'resolvedec', id }]);
}
export function reglaDecisionEscalada(id: string, j: Obj, d: number, esc: number): Obj {
  const [ii, inis] = deLaDecision(j);
  return hf('PMO', 'Decisión escalada', 3, ii, inis, `Decisión escalada (${d} d de atraso): ${T(j, 'titulo') ?? ''}`, `Superó el plazo de escalamiento (${esc} d). Requiere resolución del rol Administra.`, [{ t: 'Resolver ahora', a: 'resolvedec', id }]);
}

/** reglas de un riesgo abierto: el de su exposición (crítico, impacto o probabilidad) y el de mitigación faltante. `enM`: quien llama ve la iniciativa */
export function reglasRiesgo(rid: string, j: Obj, ii: string | null, enM: boolean, critico: boolean, e: number): Obj[] {
  const out: Obj[] = [], inis = enM ? [ii!] : [], fx = (t: string) => [{ t, a: 'fxrisk', id: rid }];
  if (critico)
    out.push(hf('Riesgos', 'Impacto alto + Probabilidad alta', 3, ii, inis, `Riesgo crítico (${int(e)}): ${T(j, 'desc') ?? ''}`,
      cat('Impacto ', T(j, 'imp'), '/5 · Probabilidad ', T(j, 'prob'), '/5 · ', T(j, 'estado') ?? '', '. Dueño: ', (T(j, 'dueno') ?? '') === '' ? 'sin dueño' : T(j, 'dueno'), '.'), fx('Ver riesgo'), rid));
  else if (num(j, 'imp') >= 4)
    out.push(hf('Riesgos', 'Impacto alto', 2, ii, inis, `Impacto alto: ${T(j, 'desc') ?? ''}`, cat('Impacto ', T(j, 'imp'), '/5 con probabilidad ', T(j, 'prob'), '/5 (exposición ', int(e), ').'), fx('Ver riesgo'), rid));
  else if (num(j, 'prob') >= 4)
    out.push(hf('Riesgos', 'Probabilidad alta', 2, ii, inis, `Probabilidad alta: ${T(j, 'desc') ?? ''}`, cat('Probabilidad ', T(j, 'prob'), '/5 con impacto ', T(j, 'imp'), '/5 (exposición ', int(e), ').'), fx('Ver riesgo'), rid));
  if (e >= 10 && vacio(j, 'mit'))
    out.push(hf('Riesgos', 'Sin plan de mitigación', 2, ii, inis, `Sin mitigación definida: ${T(j, 'desc') ?? ''}`, `Exposición ${int(e)}. Define plan y dueño.`, fx('Definir mitigación'), rid));
  return out;
}

export async function hallazgos(ctx: Ctx, c: Obj): Promise<Obj> {
  const hoy = await ctx.hoy(), cfg = await ctx.cfg();
  const cap = Math.max(1, Math.round(await ctx.cfgNum('capacidadMax')));
  const esc = Math.round(await ctx.cfgNum('decEscalaDias'));
  const M: Record<string, Obj> = {}, ids: string[] = [];
  const activas = await fasesActivas(ctx), capPers: Obj = isObj(cfg.capPers) ? cfg.capPers : {};
  const iniciales = await fasesIniciales(ctx);
  const capDe = (lider: string | null): number => capacidadDe(lider, capPers, cap);
  for (const r of await vis(ctx, 'APIH_Proyectos', 'APIH_Propuestas')) { M[r.id] = { ...r.j, _prop: T(r.j, 'tipo') === 'Propuesta' || r.lista === 'APIH_Propuestas' }; ids.push(r.id); }
  const out: Obj[] = [], pun: Obj = {}, evmm: Obj = {}, semm: Obj = {}, camm: Obj = {};
  const hitos = (await vis(ctx, 'APIH_Hitos')), riesgos = await vis(ctx, 'APIH_Riesgos'), decis = await vis(ctx, 'APIH_Decisiones');
  const carga: Record<string, string[]> = {};
  for (const k of ids) {
    const j = M[k];
    if (!j._prop && noEn(T(j, 'estado'), FIN) && en(T(j, 'fase'), activas) && (T(j, 'lider') ?? '') !== '') (carga[T(j, 'lider')!] ??= []).push(k);
  }
  Object.assign(pun, puntajes(c, M, ids, cap, capPers));
  // valor ganado contra la línea base
  for (const k of ids) {
    const j = M[k], b = j.base, ci = c.ini?.[k];
    if (j._prop || !ci || !isObj(b) || !(num(b, 'pres') > 0) || (T(b, 'moneda') ?? monedaDe(j)) !== monedaDe(j) || vacio(b, 'inicio') || vacio(b, 'fin')) continue;
    const bi = fechaDe(b, 'inicio'), bf = fechaDe(b, 'fin');
    const pv = bi !== null && bf !== null ? num(b, 'pres') * Math.max(0, Math.min(1, (dia(hoy) - dia(bi)) / Math.max(1, dia(bf) - dia(bi)))) : null;
    const ev = num(b, 'pres') * Number(ci.avance ?? 0) / 100, ac = num(j, 'gastado');
    const bh = arr(b.hitos);
    let mov = 0, nue = 0;
    for (const h of hitos) {
      if (T(h.j, 'ini') !== k) continue;
      const o = bh.find(x => T(x, 'id') === T(h.j, 'id'));
      if (!o) nue++; else { const a = fechaDe(h.j, 'fecha'), bb = fechaDe(o, 'fecha'); if (a !== null && bb !== null && a > bb) mov++; }
    }
    evmm[k] = { pv, ev, ac, spi: pv !== null && pv > 0 ? ev / pv : null, cpi: ac > 0 ? ev / ac : null, dfin: ci.forecast && bf ? dia(ci.forecast) - dia(bf) : null, movidos: mov, nuevos: nue };
  }

  // ===== Reglas PMO =====
  for (const k of ids) {
    const j = M[k]; if (j._prop) continue;
    const estado = T(j, 'estado');
    const hecho = en(estado, ['Finalizado', 'Cancelado']);
    if (estado === 'Stand By') continue;
    const ci = c.ini?.[k]; if (!ci) continue;
    if (!hecho && estado === 'En curso' && en(T(j, 'fase'), activas)) {
      const d = Number(ci.desv ?? 0), tol = await ctx.umbral(j, 'tolDesv');
      if (d > tol) out.push(reglaAtraso(k, j, { desv: d, avance: Number(ci.avance), esperado: Number(ci.esperado), forecast: ci.forecast }, ci.rag?.rag as string));
      const em = evmm[k];
      if (em && bajoLineaBase(em.spi, em.cpi)) out.push(reglaLineaBase(k, T(j, 'titulo'), em.spi, em.cpi, em.dfin));
      const du = Number(ci.dsu ?? 999), thr = await ctx.umbral(j, 'diasSinUpdate');
      if (du > thr) out.push(reglaSinActualizar(k, j, du, thr));
    }
    const er = fechaDe(j, 'estadoRev');
    if (estado === 'Pausado' && !vacio(j, 'estadoRev') && er !== null && er < hoy) out.push(reglaPausaVencida(k, j, er));
    if (!hecho && estado === 'En curso') {
      const hv = hitos.map(h => h.j).filter(h => T(h, 'ini') === k && T(h, 'completado') !== 'true' && fechaDe(h, 'fecha') !== null && fechaDe(h, 'fecha')! < hoy)
        .sort((a, b) => (fechaDe(a, 'fecha')! < fechaDe(b, 'fecha')! ? -1 : fechaDe(a, 'fecha')! > fechaDe(b, 'fecha')! ? 1 : (T(a, 'id') ?? '') < (T(b, 'id') ?? '') ? -1 : 1));
      if (hv.length > 0) out.push(reglaHitoVencido(k, T(j, 'titulo'), hv, hv.length, hoy));
    }
  }
  // decisiones vencidas y escaladas
  const decP = decis.filter(r => T(r.j, 'estado') === 'Pendiente' && !vacio(r.j, 'limite') && !((T(r.j, 'ini') ?? '') !== '' && !(T(r.j, 'ini')! in M)));
  for (const r of decP) {
    const l = fechaDe(r.j, 'limite'); if (l === null) continue;
    const d = dia(hoy) - dia(l);
    if (d > 0) out.push(reglaDecisionVencida(r.id, r.j, d));
  }
  for (const r of decP) {
    const l = fechaDe(r.j, 'limite'); if (l === null) continue;
    const d = dia(hoy) - dia(l);
    if (d > esc) out.push(reglaDecisionEscalada(r.id, r.j, d, esc));
  }
  // ===== Reglas de riesgos =====
  for (const r of riesgos) {
    const j = r.j; if (T(j, 'estado') === 'Cerrado') continue;
    const ii = T(j, 'ini'), enM = ii !== null && ii in M;
    if (enM && en(T(M[ii!], 'estado'), ['Finalizado', 'Cancelado', 'Aprobada', 'Rechazada', 'Retirada', 'Stand By'])) continue;
    out.push(...reglasRiesgo(r.id, j, ii, enM, c.riesgos?.[r.id]?.critico === true, Number(c.riesgos?.[r.id]?.expo ?? 0)));
  }
  // dependencias críticas
  for (const k of ids) {
    const j = M[k]; if (j._prop || en(T(j, 'estado'), FIN)) continue;
    for (const depv of isArr(j.deps) ? j.deps : []) {
      const dep = typeof depv === 'string' ? depv : JSON.stringify(depv);
      if (!(dep in M)) continue;
      const dj = M[dep];
      if (en(T(dj, 'estado'), dj._prop ? ['Rechazada', 'Retirada'] : ['Cancelado'])) { out.push(reglaDependenciaCancelada(k, j, dep, T(dj, 'titulo'))); continue; }
      if (en(T(dj, 'estado'), [dj._prop ? 'Aprobada' : 'Finalizado', dj._prop ? 'Rechazada' : 'Cancelado', 'Retirada', 'Stand By'])) continue;
      const why: string[] = [];
      if (T(dj, 'rag') === 'Rojo') why.push('RAG Rojo');
      if (c.ini?.[dep]?.atrasado === true) why.push(`atrasada +${c.ini[dep].desv ?? '0'} d`);
      const rc = riesgos.filter(q => T(q.j, 'ini') === dep && c.riesgos?.[q.id]?.critico === true).length;
      if (rc > 0) why.push(`${rc} riesgo(s) crítico(s)`);
      if (why.length > 0) out.push(reglaDependencia(k, j, dep, T(dj, 'titulo'), why, c.ini?.[dep]?.forecast ?? null));
    }
  }
  // ===== Reglas de roadmap =====
  for (const l of Object.keys(carga).sort()) {
    const a = carga[l];
    if (a.length > capDe(l)) out.push(reglaSobrecarga(l, a, a.map(t => T(M[t], 'titulo')), capDe(l)));
  }
  for (const k of ids) {
    const j = M[k]; if (j._prop || en(T(j, 'estado'), FIN)) continue;
    const ci = c.ini?.[k];
    if (isArr(j.deps) && !vacio(j, 'inicioPlan')) {
      for (const depv of j.deps) {
        const dep = typeof depv === 'string' ? depv : JSON.stringify(depv);
        if (!(dep in M)) continue;
        const dj = M[dep];
        if (en(T(dj, 'estado'), ['Finalizado', 'Cancelado', 'Aprobada', 'Rechazada', 'Retirada', 'Stand By'])) continue;
        const fe = c.ini?.[dep]?.forecast ?? null, ip = fechaDe(j, 'inicioPlan');
        if (fe !== null && ip !== null && ip < fe && (T(dj, 'fase') !== null && T(dj, 'fase') !== 'Cierre') && T(j, 'estado') === 'En curso' && (en(T(j, 'fase'), iniciales) || ip > hoy))
          out.push(reglaSecuencia(k, j, ip, T(dj, 'titulo'), fe));
      }
    }
    if (en(T(j, 'fase'), activas) && !vacio(j, 'finPlan') && ci) {
      const fp = fechaDe(j, 'finPlan'), fc: string | null = ci.forecast ?? null;
      if (fp !== null && fc !== null) {
        const h = reglaDesfase(k, j, fp, fc);
        if (h) out.push(h);
      }
    }
  }
  // propuestas candidatas a iniciar (las 3 de mayor puntaje)
  const cands = ids.filter(k => M[k]._prop && T(M[k], 'estado') === 'Vigente' && (T(M[k], 'fase') === 'Aprobación' || (T(M[k], 'fase') === 'Evaluación' && Math.round(Number(pun[k] ?? 0)) >= 70)))
    .map(k => ({ k, pt: Math.round(Number(pun[k] ?? 0)) })).sort((a, b) => b.pt - a.pt || (a.k < b.k ? -1 : 1)).slice(0, 3);
  for (const cd of cands) {
    const j = M[cd.k], nl = (carga[T(j, 'lider') ?? '\u0000'] ?? []).length;
    out.push(reglaCandidata(cd.k, j, cd.pt, nl, capDe(T(j, 'lider'))));
  }
  for (const k of ids) {
    const j = M[k]; if (!j._prop || en(T(j, 'estado'), ['Aprobada', 'Rechazada', 'Retirada', 'Stand By'])) continue;
    const f0 = fechaDe(j, 'faseDesde') ?? fechaDe(j, 'actualizada') ?? fechaDe(j, 'creada') ?? hoy;
    const dias = dia(hoy) - dia(f0);
    const ua = await ctx.umbral(j, 'propDiasAmb'), ur = await ctx.umbral(j, 'propDiasRojo');
    const amb = ua || CFG_DEF.propDiasAmb, roj = ur || CFG_DEF.propDiasRojo;
    semm[k] = { dias, nivel: dias > roj ? 'rojo' : dias > amb ? 'amb' : 'ok' };
    if (T(j, 'estado') === 'Vigente' && dias > amb) out.push(reglaEstancada(k, j, dias, amb, roj));
    const er = fechaDe(j, 'estadoRev');
    if (T(j, 'estado') === 'En espera' && !vacio(j, 'estadoRev') && er !== null && er < hoy) out.push(reglaEsperaVencida(k, j, er));
    const falta = faltaPropuesta(T(j, 'fase'), { sponsor: vacio(j, 'sponsor'), bc: vacio(j, 'bc'), costo: !(num(j, 'presupuesto') > 0), beneficio: !(num(j, 'beneficio') > 0) });
    if (falta.length > 0 && T(j, 'estado') === 'Vigente') out.push(reglaIncompleta(k, j, falta));
  }
  for (const k of ids) {
    const j = M[k]; if (j._prop || en(T(j, 'estado'), FIN)) continue;
    if (T(j, 'prioridad') === 'Baja' && en(T(j, 'fase'), iniciales) && (carga[T(j, 'lider') ?? '\u0000'] ?? []).length > capDe(T(j, 'lider')))
      out.push(reglaPausar(k, T(j, 'titulo')));
  }
  // cambios que quien llama puede resolver
  const per = await ctx.perfil();
  if (per) {
    const solo = await ctx.soloLectura();
    for (const q of await vis(ctx, 'APIH_Cambios')) {
      if (T(q.j, 'estado') !== 'Solicitado') continue;
      const ir = (await vis(ctx, 'APIH_Proyectos', 'APIH_Propuestas')).find(i => i.id === T(q.j, 'ini'));
      const j = M[T(q.j, 'ini') ?? ''] ?? {};
      const sp = T(j, 'sponsor');
      camm[q.id] = !solo && (await ctx.editaArea(ir?.area ?? null))
        && (per.rol === 'admin' || (per.rol === 'editor' && per.gobierna) || (sp !== null && sp !== '' && [per.nombre ?? '', per.email].includes(sp)))
        && (per.rol === 'admin' || (T(q.j, 'solicita') ?? '') !== ((per.nombre ?? '') !== '' ? per.nombre : per.email));
    }
  }
  // uid por orden de generación; orden por severidad (estable)
  const res = out.map((f: Obj, o) => ({ ...f, uid: 'F' + o })).sort((a: Obj, b: Obj) => b.sev - a.sev);
  return { hallazgos: res, puntajes: pun, evm: evmm, sem: semm, cambios: camm };
}
