/* Avisos y notificaciones: apih_notif_catalogo, apih_notif_pref, apih_aviso_mk/aplica, apih_avisos. */
import { T, arr, isArr, isObj, norm, cut, num, type Obj } from '../lib/j.js';
import { dia, fechaDe, fmtD } from '../lib/fecha.js';
import { Ctx, jd } from '../domain/ctx.js';
import { vis } from '../domain/lectura.js';
import { cat, } from './hallazgos.js';
import { fasesActivas } from './calculos.js';

export const CATALOGO: Obj = {
  canales: [['app', 'En la app', true], ['correo', 'Correo', false], ['teams', 'Teams', false]],
  destinos: [['lider', 'Líder'], ['sponsor', 'Sponsor'], ['resp', 'Responsable directo'], ['pmo', 'PMO (Administra)']],
  grupos: { plazos: 'Plazos y compromisos', riesgos: 'Riesgos y decisiones', salud: 'Salud y avance', colab: 'Colaboración', gob: 'Gobierno y cambios' },
  tipos: [
    { id: 'hito_prox', g: 'plazos', l: 'Hito por vencer', d: 'Un hito pendiente vence en los próximos días.', sev: 1, on: true, dest: ['resp', 'lider'], dias: 3, diasL: 'días de anticipación' },
    { id: 'hito_venc', g: 'plazos', l: 'Hito vencido', d: 'Un hito de un proyecto en curso pasó su fecha sin completarse.', sev: 2, on: true, dest: ['resp', 'lider'] },
    { id: 'comp_prox', g: 'plazos', l: 'Compromiso por vencer', d: 'Un compromiso abierto vence en los próximos días.', sev: 1, on: true, dest: ['resp'], dias: 3, diasL: 'días de anticipación' },
    { id: 'comp_venc', g: 'plazos', l: 'Compromiso vencido', d: 'Un compromiso abierto pasó su fecha límite.', sev: 2, on: true, dest: ['resp', 'pmo'] },
    { id: 'riesgo_crit', g: 'riesgos', l: 'Riesgo crítico abierto', d: 'Un riesgo abierto supera el umbral de exposición crítica.', sev: 3, on: true, dest: ['resp', 'lider'] },
    { id: 'dec_venc', g: 'riesgos', l: 'Decisión vencida', d: 'Una decisión pendiente pasó su fecha límite.', sev: 2, on: true, dest: ['resp', 'pmo'] },
    { id: 'atraso', g: 'salud', l: 'Proyecto atrasado', d: 'La fecha proyectada supera la tolerancia de desviación.', sev: 2, on: true, dest: ['lider', 'sponsor'] },
    { id: 'sin_update', g: 'salud', l: 'Proyecto sin actualización', d: 'Se superó el plazo sin actualizar el avance.', sev: 1, on: true, dest: ['lider'] },
    { id: 'prop_estancada', g: 'salud', l: 'Propuesta estancada', d: 'Una propuesta lleva más días de lo esperado en su fase.', sev: 1, on: false, dest: ['lider'] },
    { id: 'ev_rag', g: 'salud', l: 'Salud pasa a Rojo', d: 'Un proyecto cambió su RAG a Rojo (últimos 14 días).', sev: 3, on: true, dest: ['lider', 'sponsor', 'pmo'], ev: true },
    { id: 'ev_fase', g: 'salud', l: 'Cambio de fase', d: 'Una iniciativa avanzó de fase (últimos 14 días).', sev: 1, on: true, dest: ['lider', 'sponsor'], ev: true },
    { id: 'ev_asigna', g: 'colab', l: 'Te asignaron como responsable', d: 'Quedaste como responsable o dueño de una iniciativa, hito o riesgo.', sev: 1, on: true, dest: ['resp'], ev: true, fijoDest: true },
    { id: 'ev_comentario', g: 'colab', l: 'Comentario nuevo', d: 'Otra persona comentó una iniciativa que lideras o patrocinas.', sev: 1, on: true, dest: ['lider', 'sponsor'], ev: true },
    { id: 'cambio_pend', g: 'gob', l: 'Solicitud de cambio pendiente', d: 'Hay una solicitud de cambio esperando aprobación.', sev: 2, on: true, dest: ['pmo'] },
    { id: 'cambio_res', g: 'gob', l: 'Solicitud de cambio resuelta', d: 'Se aprobó o rechazó una solicitud que hiciste (últimos 14 días).', sev: 1, on: true, dest: ['resp'], ev: true, fijoDest: true },
  ],
};
const nn = (v: any) => (v === undefined || v === null ? undefined : v);
const primero = (...v: any[]) => v.find(x => x !== undefined && x !== null) ?? null;

/** apih_notif_pref: preferencia efectiva de un tipo de aviso para una persona (organización + personal) */
export async function notifPref(ctx: Ctx, email: string, id: string): Promise<Obj> {
  const c = CATALOGO.tipos.find((t: Obj) => t.id === id) ?? {};
  const o = (isObj((await ctx.cfg()).notif) && isObj((await ctx.cfg()).notif.tipos) && isObj((await ctx.cfg()).notif.tipos[id])) ? (await ctx.cfg()).notif.tipos[id] : {};
  const ur = jd(await ctx.uow.row('APIH_Config', 'cfgU:' + email));
  const pv = ur && isObj(ur.v) && isObj(ur.v.notif) && isObj(ur.v.notif.tipos) && isObj(ur.v.notif.tipos[id]) ? ur.v.notif.tipos[id] : {};
  return {
    on: primero(pv.on, o.on, c.on), dest: primero(o.dest, c.dest), dias: primero(o.dias, c.dias),
    canales: { app: true, correo: false, teams: false, ...(isObj(o.canales) ? o.canales : {}), ...(isObj(pv.canales) ? pv.canales : {}) },
  };
}
const mk = (id: string, key: string | null, ini: string | null, texto: string | null, ts: string | null, sev: number | null = null): Obj | null => {
  const c = CATALOGO.tipos.find((t: Obj) => t.id === id); if (!c) return null;
  return { key: key === null ? null : id + ':' + key, tipo: id, g: c.g, sev: sev ?? c.sev, ini, titulo: c.l, texto, ts };
};
function aplica(p: Obj, ini: Obj | null, resp: string | null, u: string, adm: boolean): boolean {
  if (T(p, 'on') !== 'true') return false;
  return arr(p.dest).some((k: any) => {
    k = String(k);
    return (k === 'lider' && ini !== null && norm(T(ini, 'lider')) === u) || (k === 'sponsor' && ini !== null && norm(T(ini, 'sponsor')) === u)
      || (k === 'resp' && (resp ?? '') !== '' && norm(resp) === u) || (k === 'pmo' && adm);
  });
}
const nd = (s: string | null, d: string): number | null => (s === null ? null : dia(s) - dia(d));

/** Texto del cambio de salud a Rojo que trae una entrada de la bitácora, o null. Cubre el cambio automático (reglas), la edición de la ficha y la actualización semanal. */
function pasaARojo(t: string): string | null {
  if (/^RAG [^;]*→ Rojo/.test(t)) return t;
  const m = /^(?:Actualizada: |Actualización semanal: (?:Avance [\d.]+% → [\d.]+%; )?)RAG:? ([^;.]*→ Rojo)/.exec(t);
  return m ? 'RAG ' + m[1] : null;
}
/** apih_avisos */
export async function avisos(ctx: Ctx, calc: Obj): Promise<Obj> {
  const hoy = await ctx.hoy(), cfg = await ctx.cfg(), em = await ctx.email(), pf = await ctx.perfil();
  if (!pf) return { catalogo: CATALOGO, prefs: {}, avisos: [] };
  const u = norm((pf.nombre ?? '') !== '' ? pf.nombre : pf.email), adm = pf.app_rol === 'Administra';
  const P: Obj = {};
  for (const t of CATALOGO.tipos) P[t.id] = await notifPref(ctx, em, t.id);
  const ph = Math.round(Number(P.hito_prox?.dias)), pc = Math.round(Number(P.comp_prox?.dias));
  const ventana = 14, avs: Obj[] = [], push = (a: Obj | null) => { if (a) avs.push(a); };
  const I: Record<string, { l: string; j: Obj; viva: boolean }> = {};
  for (const r of await vis(ctx, 'APIH_Proyectos', 'APIH_Propuestas'))
    I[r.id] = { l: r.lista, j: r.j, viva: (T(r.j, 'estado') ?? '') !== 'Stand By' && !(r.lista === 'APIH_Propuestas' ? ['Aprobada', 'Rechazada', 'Retirada'] : ['Finalizado', 'Cancelado']).includes(T(r.j, 'estado') ?? '') };
  // hitos pendientes de proyectos en curso
  for (const r of await vis(ctx, 'APIH_Hitos')) {
    const h = r.j; if ((T(h, 'completado') ?? 'false') === 'true') continue;
    const ij = I[T(h, 'ini') ?? '\u0000']; if (!ij || !ij.viva || (T(ij.j, 'estado') ?? '') !== 'En curso') continue;
    const d = nd(fechaDe(h, 'fecha'), hoy), tit = T(ij.j, 'titulo');
    if (d === null) continue;
    if (d < 0) { if (aplica(P.hito_venc, ij.j, T(h, 'resp'), u, adm)) push(mk('hito_venc', T(h, 'id'), T(h, 'ini'), cat('«', T(h, 'nombre'), '» venció hace ', -d, ' d (', fmtD(T(h, 'fecha')), ') · ', tit), T(h, 'fecha'), -d > 30 ? 3 : 2)); }
    else if (d <= ph && aplica(P.hito_prox, ij.j, T(h, 'resp'), u, adm)) push(mk('hito_prox', T(h, 'id'), T(h, 'ini'), cat('«', T(h, 'nombre'), '» vence ', d === 0 ? 'hoy' : 'en ' + d + ' d', ' (', fmtD(T(h, 'fecha')), ') · ', tit), T(h, 'fecha')));
  }
  // compromisos abiertos
  for (const r of await vis(ctx, 'APIH_Compromisos')) {
    const c = r.j; if (T(c, 'estado') !== 'Abierto' || (T(c, 'limite') ?? '') === '') continue;
    let ij: Obj | null = null;
    if ((T(c, 'ini') ?? '') !== '') { const x = I[T(c, 'ini')!]; if (!x) continue; if (T(x.j, 'estado') === 'Stand By') continue; ij = x.j; }
    const d = nd(fechaDe(c, 'limite'), hoy); if (d === null) continue;
    const resp = (T(c, 'resp') ?? '') === '' ? 'sin responsable' : T(c, 'resp');
    if (d < 0) { if (aplica(P.comp_venc, ij, T(c, 'resp'), u, adm)) push(mk('comp_venc', T(c, 'id'), T(c, 'ini'), `«${cut(T(c, 'texto'), 70)}» venció hace ${-d} d · ${resp}`, T(c, 'limite'))); }
    else if (d <= pc && aplica(P.comp_prox, ij, T(c, 'resp'), u, adm)) push(mk('comp_prox', T(c, 'id'), T(c, 'ini'), `«${cut(T(c, 'texto'), 70)}» vence ${d === 0 ? 'hoy' : 'en ' + d + ' d'} · ${resp}`, T(c, 'limite')));
  }
  // riesgos críticos abiertos
  for (const r of await vis(ctx, 'APIH_Riesgos')) {
    const x = r.j; if (T(x, 'estado') === 'Cerrado') continue;
    const rc = calc.riesgos?.[T(x, 'id') ?? '']; if (rc?.critico !== true) continue;
    const ij = I[T(x, 'ini') ?? '\u0000']; if (!ij || !ij.viva) continue;
    if (aplica(P.riesgo_crit, ij.j, T(x, 'dueno'), u, adm))
      push(mk('riesgo_crit', T(x, 'id'), T(x, 'ini'), cat('Exposición ', String(rc.expo), ': ', cut(T(x, 'desc'), 80), ' · ', T(ij.j, 'titulo')), (T(x, 'fIdent') ?? '') !== '' ? T(x, 'fIdent') : hoy));
  }
  // decisiones pendientes vencidas
  for (const r of await vis(ctx, 'APIH_Decisiones')) {
    const x = r.j; if (T(x, 'estado') !== 'Pendiente' || (T(x, 'limite') ?? '') === '') continue;
    const l = fechaDe(x, 'limite'); if (l !== null && l >= hoy) continue;
    let ij: Obj | null = null;
    if ((T(x, 'ini') ?? '') !== '') { const y = I[T(x, 'ini')!]; if (!y) continue; ij = y.j; }
    if (aplica(P.dec_venc, ij, T(x, 'solicita'), u, adm)) push(mk('dec_venc', T(x, 'id'), T(x, 'ini'), l === null ? null : `«${cut(T(x, 'titulo'), 70)}» venció hace ${dia(hoy) - dia(l)} d`, T(x, 'limite')));
  }
  // salud de los proyectos activos y propuestas estancadas
  const activas = await fasesActivas(ctx);
  for (const id of Object.keys(I).sort((a, b) => a.length - b.length || (a < b ? -1 : 1))) {
    const ij = I[id], j = ij.j; if (!ij.viva) continue;
    if (ij.l === 'APIH_Proyectos' && (T(j, 'tipo') ?? '') !== 'Propuesta') {
      if (activas.includes(T(j, 'fase') ?? '') && T(j, 'estado') === 'En curso') {
        const c = calc.ini?.[id];
        if (c?.atrasado === true && aplica(P.atraso, j, null, u, adm)) push(mk('atraso', id, id, cat(T(j, 'titulo'), ': +', String(c.desv), ' d sobre el plan'), hoy));
        const dsu = c?.dsu ?? 999;
        if (dsu > (await ctx.umbral(j, 'diasSinUpdate')) && aplica(P.sin_update, j, null, u, adm))
          push(mk('sin_update', id, id, cat(T(j, 'titulo'), ': ', dsu >= 999 ? 'sin registro de actualización' : dsu + ' d sin actualizar'), hoy));
      }
    } else if (ij.l === 'APIH_Propuestas' && T(j, 'estado') === 'Vigente') {
      const f0 = fechaDe(j, 'faseDesde') ?? fechaDe(j, 'actualizada') ?? fechaDe(j, 'creada') ?? hoy, d = dia(hoy) - dia(f0);
      const ua = await ctx.umbral(j, 'propDiasAmb'), amb = Math.round(ua ? ua : 30);
      if (d > amb && aplica(P.prop_estancada, j, null, u, adm)) push(mk('prop_estancada', id, id, cat(T(j, 'titulo'), ': ', d, ' d en la fase ', T(j, 'fase')), hoy));
    }
  }
  // solicitudes de cambio
  for (const r of await vis(ctx, 'APIH_Cambios')) {
    const x = r.j, ij = I[T(x, 'ini') ?? '\u0000']; if (!ij) continue;
    const base = (T(x, 'desc') ?? '') !== '' ? T(x, 'desc') : T(x, 'id');
    if (T(x, 'estado') === 'Solicitado') {
      if (aplica(P.cambio_pend, ij.j, T(x, 'aprobador'), u, adm))
        push(mk('cambio_pend', T(x, 'id'), T(x, 'ini'), cat(T(x, 'tipo'), ': ', cut(base, 70), ' · pide ', (T(x, 'solicita') ?? '') !== '' ? T(x, 'solicita') : '—'), (T(x, 'creada') ?? '') !== '' ? T(x, 'creada') : hoy));
    } else if ((T(x, 'fDec') ?? '') !== '' && fechaDe(x, 'fDec') !== null && dia(hoy) - dia(fechaDe(x, 'fDec')!) <= ventana) {
      if (aplica(P.cambio_res, ij.j, T(x, 'solicita'), u, adm))
        push(mk('cambio_res', T(x, 'id'), T(x, 'ini'), `Tu solicitud de ${(T(x, 'tipo') ?? '').toLowerCase()} fue ${(T(x, 'estado') ?? '').toLowerCase()} · ${cut(base, 60)}`, T(x, 'fDec')));
    }
  }
  // eventos de la bitácora (últimos 14 días; no avisan al autor)
  const rojo = new Map<string, Obj>();   // un solo aviso de «pasa a Rojo» por iniciativa: el más reciente
  for (const r of await vis(ctx, 'APIH_Bitacora')) {
    const x = r.j; if ((T(x, 'ini') ?? '') === '') continue;
    const ts = (T(x, 'ts') ?? '').slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(ts) || dia(hoy) - dia(ts) > ventana) continue;
    if (norm(T(x, 'autor')) === u) continue;
    const ij = I[T(x, 'ini')!]; if (!ij) continue;
    const t = T(x, 'texto') ?? '', tit = T(ij.j, 'titulo'), tipo = T(x, 'tipo');
    if (tipo === 'Comentario' && !/^Estrella Michelin/.test(t) && aplica(P.ev_comentario, ij.j, null, u, adm))
      push(mk('ev_comentario', T(x, 'id'), T(x, 'ini'), cat(T(x, 'autor'), ': «', cut(t, 90), '» · ', tit), ts));
    if (tipo === 'Cambio' && /^Cambio de fase/.test(t) && aplica(P.ev_fase, ij.j, null, u, adm))
      push(mk('ev_fase', T(x, 'id'), T(x, 'ini'), cat(tit, ': ', t.replace(/^Cambio de fase: /, '').replace(/ \(forzado[\s\S]*$/, '')), ts));
    const aRojo = tipo === 'Cambio' || tipo === 'Actualización' ? pasaARojo(t) : null;
    if (aRojo !== null && aplica(P.ev_rag, ij.j, null, u, adm)) {
      const previo = rojo.get(T(x, 'ini')!), a = mk('ev_rag', T(x, 'id'), T(x, 'ini'), cat(tit, ': ', aRojo), ts);
      if (a && (!previo || (previo.ts ?? '') <= ts)) rojo.set(T(x, 'ini')!, a);
    }
    if (tipo === 'Edición' && P.ev_asigna?.on === true) {
      const re = /^(Hito|Riesgo|Decisión|Compromiso|Cambio) «([\s\S]*?)» — /, m = re.exec(t);
      const body = m ? t.replace(re, '') : t, ent = m ? m[2] : '', kind = m ? m[1] : 'Iniciativa';
      const partes = body.split(' | '), pos = (p: string) => ({ a: p.indexOf(': '), b: p.indexOf(' → ') });
      if (partes.every(p => { const { a, b } = pos(p); return a >= 1 && b > a; })) {
        for (const p of partes) {
          const { a, b } = pos(p), f1 = p.slice(0, a), f2 = p.slice(a + 2, b), f3 = p.slice(b + 3);
          if (/^(Responsable|Dueño)$/.test(f1) && norm(f3) === u)
            push(mk('ev_asigna', (T(x, 'id') ?? '') + f1, T(x, 'ini'), cat(ent !== '' ? kind + ' «' + ent + '»' : tit, ': ahora eres ', f1 === 'Dueño' ? 'dueño' : 'responsable', ' (antes ', f2, ') · ', tit), ts));
        }
      }
    }
  }
  avs.push(...rojo.values());
  // canales por los que se entrega cada aviso
  const canalOn = isObj(cfg.notif) && isObj(cfg.notif.canalOn) ? cfg.notif.canalOn : {};
  const final = avs.map((q, i) => ({ q, i })).sort((a, b) => (a.q.ts === b.q.ts ? 0 : (a.q.ts ?? '') < (b.q.ts ?? '') ? 1 : -1) || b.q.sev - a.q.sev || a.i - b.i).map(({ q }) => ({
    ...q, canales: CATALOGO.canales.map((c: any[]) => c[0]).filter((c: string) => P[q.tipo]?.canales?.[c] === true && (c === 'app' || T(canalOn, c) === 'true')),
  }));
  return { catalogo: CATALOGO, prefs: P, avisos: final };
}
void num; void nn; void isArr;
