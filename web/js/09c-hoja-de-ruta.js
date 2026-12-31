/* 09c-hoja-de-ruta — pantalla «Hoja de ruta iniciativas prioritarias»: marca, texto generado, texto que va a la lámina y vista de la lámina.
   Todo se guarda con apih_hoja_ruta_guardar: el servidor autoriza, valida y decide qué texto se conserva al volver a generar. */
import { ENLACES } from './00-registro.js';
import { $, St, byId, clone, diasSinUpd, diffD, esProp, esc, fmtD, hitosDe, hoy, icon, inArea, isLive, riesgoAbierto, riesgosDe, scopeAll } from './01-nucleo.js';
import { HR_COLS, HR_ETAPAS, atencionDe, atenciones, hrLista, hrMesTx, hrOrdenar, hrVigente, rutaDe } from './02b-hoja-ruta-datos.js';
import { Acts, Chg, F, Modal, UI, Views, btn, copyText, pageHead, refresh, render, selOpts, toast } from './03-interfaz.js';
import { DataService } from './02-datos.js';
import { downloadBlob } from './03b-interfaz-excel-formularios.js';
import { cmdServidor } from './04-flujos.js';
import { esAdministra, puedeEditarIni, soloLectura } from './07b-gobierno-analisis-capacidad.js';
import { GENE, cargarGenerador } from './08-cargador.js';
import { numberDeck, slideHTML } from './09-presentaciones.js';
import { pptxBlob } from './09b-presentaciones-pptx-proposito.js';

const marca = () => esAdministra() && !soloLectura();
const edita = i => !soloLectura() && puedeEditarIni(i);
const estado = i => { const r = rutaDe(i); return r.nuevo.length ? ['Texto nuevo', '#CA5010'] : !Object.keys(r.gen).length && !Object.keys(r.fin).length ? ['Sin generar', '#605E5C'] : Object.keys(r.fin).some(k => JSON.stringify(r.fin[k]) !== JSON.stringify(r.gen[k])) ? ['Editada', '#0F6CBD'] : ['Generada', '#107C10']; };
/* seguimiento: cuándo se actualizó; con más de una semana se destaca (los días los calcula el servidor) */
const frescura = i => { const d = diasSinUpd(i); return d > 7 ? `<em class="pill hr-atraso" style="--c:#C50F1F">${d >= 999 ? 'Sin actualizar' : 'Sin actualizar · ' + d + ' d'}</em>` : `<small class="hr-upd">Actualizado ${d > 0 ? 'hace ' + d + ' d' : 'hoy'}</small>`; };
const guardar = (id, datos, msg, antes) => cmdServidor('apih_hoja_ruta_guardar', { p_id: id, p_datos: datos, ...(antes && (0, ENLACES.alAbrir)(antes)) }, msg);
/* borrador de lo que se está escribiendo (sobrevive a los repintados) */
const borrador = id => (F('hr', { sel: '', d: {} }).d[id] = F('hr', {}).d[id] || {});
const valor = (i, k) => { const d = borrador(i.id); return k in d ? d[k] : rutaDe(i).fin[k] != null ? rutaDe(i).fin[k] : (k === 'barras' ? [] : ''); };

/* lo que cada campo del borrador mostraba al empezar a escribirlo, y lo que otra persona dejó si un guardado dio conflicto */
const VISTO = {}, AJENO = {};
const visto = id => VISTO[id] || (VISTO[id] = {});
const soltar = (id, k) => { if (k) { delete visto(id)[k]; delete (AJENO[id] || {})[k]; } else { delete VISTO[id]; delete AJENO[id]; } };
const finDe = (i, k) => (rutaDe(i).fin[k] != null ? rutaDe(i).fin[k] : k === 'barras' ? [] : '');
/* guarda con los valores que se veían; si otra persona cambió alguno, se muestra el suyo y repetir «Guardar» lo reemplaza */
async function guardarTexto(id, datos, ks, msg) {
  const i = byId(id), antes = Object.fromEntries(ks.map(k => [k, k in visto(id) ? visto(id)[k] : clone(finDe(i, k))]));
  const r = await cmdServidor('apih_hoja_ruta_guardar', { p_id: id, p_datos: datos, ...(0, ENLACES.alAbrir)({ final: antes }) }, msg);
  const j = byId(id);
  if (r === null && j) ks.forEach(k => { if (JSON.stringify(finDe(j, k)) !== JSON.stringify(antes[k])) { visto(id)[k] = clone(finDe(j, k)); (AJENO[id] || (AJENO[id] = {}))[k] = true; } });
  return r;
}

/* ---------- la marca, en la ficha y en esta pantalla (es el mismo dato) ---------- */
function marcaHTML(i) {
  const at = i.atencion || '', ro = marca() ? '' : 'disabled';
  return `<label class="chk"><input type="checkbox" data-chg="hrpri" data-id="${esc(i.id)}" ${i.prioritaria ? 'checked' : ''} ${ro}> <span>Prioritaria</span></label>
    <label class="hr-at"><span>Nivel de atención</span><select data-chg="hrat" data-id="${esc(i.id)}" data-key="hrat-${esc(i.id)}" ${ro}>${selOpts([{ v: '', t: 'Sin nivel' }, ...atenciones().map(a => ({ v: a.n, t: a.n }))], at)}</select></label>`;
}
export const hrBarraFicha = i => !i.prioritaria && !(marca() && hrVigente(i)) ? '' : `<div class="hr-barra" ${atencionDe(i) ? `style="background:${esc(atencionDe(i).c)};color:#16161A"` : ''}>${marcaHTML(i)}${i.prioritaria ? btn('Ver en hoja de ruta', 'hrir', { cls: 'sm', d: { id: i.id } }) : ''}</div>`;
Chg.hrpri = el => cmdServidor('apih_hoja_ruta_guardar', { p_id: el.dataset.id, p_datos: { prioritaria: el.checked }, ...(0, ENLACES.alAbrir)({ prioritaria: !el.checked }) }, el.checked ? 'Marcada como prioritaria' : 'Quitada de las prioritarias').then(r => { if (r === null) render(); });
Chg.hrat = el => {
  const prev = el.dataset.prev ?? ([...el.options].find(o => o.defaultSelected) || {}).value ?? ''; el.dataset.prev = el.value;
  return cmdServidor('apih_hoja_ruta_guardar', { p_id: el.dataset.id, p_datos: { atencion: el.value }, ...(0, ENLACES.alAbrir)({ atencion: prev }) }, 'Nivel de atención actualizado').then(r => { if (r === null) render(); });
};
Acts.hrir = d => { F('hr', { sel: '', d: {} }).sel = d.id; Acts.go({ v: 'hojaruta' }); };

/* ---------- instrucciones y carga del resultado ---------- */
const corto = (s, n = 600) => String(s || '').slice(0, n);
const datosDe = i => ({
  id: i.id, titulo: i.titulo, tipo: esProp(i) ? 'Propuesta' : 'Proyecto', descripcion: corto(i.desc), area: i.area || '', fase: i.fase, estado: i.estado, salud: i.rag, avance_pct: i.avance,
  inicio_plan: i.inicioPlan || '', fin_plan: i.finPlan || i.finEst || '', resumen: corto(i.resumen), logros: corto(i.logros), proximos_pasos: corto(i.proximos), problema_o_bloqueo: corto(i.issue || i.riesgoTxt),
  hitos: hitosDe(i.id).map(h => ({ nombre: h.nombre, fecha: h.fecha, completado: !!h.completado })),
  riesgos_abiertos: riesgosDe(i.id).filter(riesgoAbierto).map(r => ({ riesgo: corto(r.desc, 200), mitigacion: corto(r.mit, 200) })),
  comentarios_recientes: St.bitacora.filter(b => b.ini === i.id && b.tipo === 'Comentario' && diffD(hoy(), String(b.ts).slice(0, 10)) <= 60).slice(-5).map(b => ({ fecha: String(b.ts).slice(0, 10), texto: corto(b.texto, 300) }))
});
export function hrInstrucciones(lista) {
  const ejemplo = { formato: 'apih-hoja-ruta', v: 1, iniciativas: [{ id: 'PRJ-000', nombre: '', desc: '', foco: '', avance: '', hito: '', riesgo: '', barras: [{ t: '', de: 'AAAA-MM', a: 'AAAA-MM', e: 'actual' }] }] };
  return ['Redacta el contenido de una lámina ejecutiva «Iniciativas prioritarias», una fila por iniciativa, a partir de los datos del final.',
    '', 'Columnas (respeta el largo máximo de cada una, en español, frases cortas y concretas):',
    '- nombre: nombre corto de la iniciativa (máx. 40).', '- desc: qué hace, en una frase (máx. 90).', '- foco: qué debe hacer TI ahora (máx. 110).',
    '- avance: avance verificable, con fecha de corte si la hay (máx. 65).', '- hito: próximo o próximos hitos con su fecha (máx. 65).', '- riesgo: principal riesgo o bloqueo (máx. 65).',
    '- barras: línea de tiempo, hasta 6 tramos {t, de, a, e}. «t» texto muy corto; «de» y «a» meses AAAA-MM; «e» es actual (en ejecución), siguiente (etapa siguiente), inicio (inicio o discovery), diseno (diseño y construcción) o hito (puesta en marcha).',
    '', 'Reglas: usa solo los datos entregados; no inventes cifras ni fechas. Si falta un dato escribe «[Por completar]». No incluyas montos.',
    'Responde SOLO con un JSON con esta forma, conservando cada «id»:', JSON.stringify(ejemplo),
    '', 'Fecha de hoy: ' + hoy(), 'Datos:', JSON.stringify(lista.map(datosDe), null, 1)].join('\n');
}
Acts.hrcopiar = d => { const L = d.id ? [byId(d.id)] : hrLista().filter(inArea); if (!L.length || !L[0]) return toast('No hay iniciativas prioritarias', 'err'); copyText(hrInstrucciones(L)); };
/* lee el resultado pegado (admite el bloque ```json) */
export function hrLeer(texto) {
  const t = String(texto || ''), a = t.indexOf('{'), z = t.lastIndexOf('}');
  let o; try { o = JSON.parse(t.slice(a, z + 1)); } catch (e) { return { error: 'No se reconoce el formato: copia la respuesta completa, desde «{» hasta «}».' }; }
  const L = Array.isArray(o.iniciativas) ? o.iniciativas : o.id ? [o] : [];
  if (!L.length) return { error: 'El resultado no trae iniciativas.' };
  const cols = [...HR_COLS.map(c => c[0]), 'barras'];
  return { filas: L.map(x => { const i = byId(String(x.id || '')), gen = {}; cols.forEach(k => { if (x[k] != null) gen[k] = x[k]; }); return { id: x.id, i: i && edita(i) ? i : null, gen, visto: i ? Object.fromEntries(Object.keys(gen).map(k => [k, rutaDe(i).gen[k] ?? null])) : {} }; }) };
}
let PEGADO = null;
Acts.hrpegar = () => { PEGADO = null; Modal.open({ title: 'Pegar resultado', wide: true, body: `<textarea id="hr_res" rows="10" data-chg="hrres" aria-label="Resultado" placeholder='{"formato":"apih-hoja-ruta", …}'></textarea><div id="hr_prev" class="mut" style="margin-top:8px">Pega la respuesta y revisa lo que se cargará.</div>`, footer: `<button class="btn" data-act="mclose">Cancelar</button><button class="btn pri" data-act="hrcargar" id="hr_ok" disabled>Cargar</button>` }); };
Chg.hrres = el => {
  const r = hrLeer(el.value), pv = $('#hr_prev'), ok = $('#hr_ok'); if (!pv) return;
  PEGADO = r.filas ? r.filas.filter(f => f.i) : null;
  pv.innerHTML = r.error ? `<div class="note bad">${esc(r.error)}</div>` : r.filas.map(f => f.i ? `<div class="row"><span class="r-m"><b>${esc(f.i.titulo)}</b><small>${esc(Object.keys(f.gen).length + ' columnas · ' + (f.gen.foco || f.gen.desc || ''))}</small></span></div>` : `<div class="note warn">${esc(String(f.id))}: no existe o no puedes editarla; se omite.</div>`).join('');
  if (ok) ok.disabled = !(PEGADO && PEGADO.length);
};
Acts.hrcargar = async () => {
  if (!PEGADO || !PEGADO.length) return; const L = PEGADO; PEGADO = null; Modal.close();
  let n = 0; for (const f of L) if (await guardar(f.i.id, { generado: f.gen }, undefined, { gen: f.visto }) !== null) n++;
  if (n) toast(n + (n === 1 ? ' iniciativa cargada' : ' iniciativas cargadas'));
};

/* ---------- edición ---------- */
Chg.hrtxt = el => { const b = visto(el.dataset.id); if (!(el.dataset.k in b)) b[el.dataset.k] = el.defaultValue; borrador(el.dataset.id)[el.dataset.k] = el.value; const c = el.parentNode.querySelector('.hr-n'); if (c) { c.textContent = el.value.length + '/' + el.dataset.max; c.classList.toggle('neg', el.value.length > +el.dataset.max); } };
const tramos = i => { const d = borrador(i.id); if (!d.barras) { visto(i.id).barras = clone(finDe(i, 'barras')); d.barras = clone(valor(i, 'barras')); } return d.barras; };
Chg.hrbar = el => { const i = byId(el.dataset.id); if (i) tramos(i)[+el.dataset.n][el.dataset.k] = el.value; };
Acts.hrbaradd = d => { const i = byId(d.id); if (!i) return; const L = tramos(i), m = hoy().slice(0, 7); if (L.length >= 6) return toast('Hasta 6 tramos', 'err'); L.push({ t: 'Nuevo tramo', de: m, a: m, e: 'actual' }); render(); };
Acts.hrbardel = d => { const i = byId(d.id); if (!i) return; tramos(i).splice(+d.n, 1); render(); };
Acts.hrguardar = async d => { const x = borrador(d.id); if (!Object.keys(x).length) return toast('No hay cambios que guardar'); if (await guardarTexto(d.id, { final: x }, Object.keys(x), 'Texto de la lámina guardado') !== null) { delete F('hr', {}).d[d.id]; soltar(d.id); } render(); };
Acts.hrusar = async d => { const i = byId(d.id); if (!i) return; const ks = d.k ? [d.k] : Object.keys(rutaDe(i).gen); if (!ks.length) return toast('Todavía no hay texto generado'); if (await guardarTexto(d.id, { usar: ks }, ks, 'Se volvió al texto generado') !== null) { const x = borrador(d.id); ks.forEach(k => { delete x[k]; soltar(d.id, k); }); } render(); };
Acts.hrsel = d => { F('hr', { sel: '', d: {} }).sel = d.id; render(); };
/* subir o bajar en la lista (y en la lámina): intercambia con la vecina que se ve y guarda el orden completo */
Acts.hrmover = d => {
  if (!marca()) return;
  const todas = hrLista().map(i => i.id), vis = todas.filter(id => inArea(byId(id)));
  const otra = vis[vis.indexOf(d.id) + Number(d.s)]; if (!otra || !vis.includes(d.id)) return;
  const a = todas.indexOf(d.id), b = todas.indexOf(otra); [todas[a], todas[b]] = [todas[b], todas[a]];
  St.cfg.hrOrden = todas; refresh();
};
/* sin la cartera en el navegador se agrega escribiendo: el servidor sugiere */
Chg.hrbuscar = async el => {
  const t = el.value.trim(), dl = $('#dl-hradd'); if (!t || !dl) return;
  const op = [...dl.options].find(o => o.value === t);
  if (op && op.dataset.id) { el.value = ''; return Chg.hradd({ value: op.dataset.id }); }
  const r = await DataService.svc.buscarIni({ area: St.cfg.areaGlobal, q: t });
  if (el.value.trim() !== t || !dl.isConnected) return;
  dl.replaceChildren(...r.filas.map(x => { const o = document.createElement('option'); o.value = x.id + ' · ' + (x.titulo || ''); o.dataset.id = x.id; return o; }));
};
Chg.hradd = el => { if (el.value) { F('hr', { sel: '', d: {} }).sel = el.value; guardar(el.value, { prioritaria: true }, 'Marcada como prioritaria'); } };

/* ---------- lámina ---------- */
const laminas = () => numberDeck(GENE.hacer('hoja_ruta', { areaObjetivo: St.cfg.areaGlobal === 'Todas' ? '' : St.cfg.areaGlobal }));
Acts.hrlamina = async () => { await cargarGenerador(); const L = laminas(); if (!L.length) return toast('Marca al menos una iniciativa como prioritaria', 'err'); Modal.open({ title: 'Lámina · Iniciativas prioritarias', wide: true, body: L.map(s => `<div class="hr-lam">${slideHTML(s)}</div>`).join(''), footer: `<button class="btn" data-act="mclose">Cerrar</button><button class="btn pri" data-act="hrpptx">Descargar PowerPoint</button>` }); };
Acts.hrpptx = async () => { try { await cargarGenerador(); downloadBlob('APIH_iniciativas_prioritarias_' + hoy() + '.pptx', await pptxBlob(laminas(), 'Iniciativas prioritarias')); toast('PowerPoint (.pptx) descargado'); } catch (e) { console.error(e); toast('No se pudo generar el PowerPoint: ' + e.message, 'err'); } };

/* ---------- pantalla ---------- */
const barrasTx = L => (L || []).length ? L.map(b => `<div>${esc(b.t)} <small class="mut">${esc(hrMesTx(b.de))} → ${esc(hrMesTx(b.a))}</small></div>`).join('') : '<span class="mut">—</span>';
function barrasEd(i) {
  const L = valor(i, 'barras'), ro = edita(i) ? '' : 'disabled';
  const c = (b, n, k, html) => html.replace('%', `data-chg="hrbar" data-id="${esc(i.id)}" data-n="${n}" data-k="${k}" data-key="hrb-${esc(i.id)}-${n}-${k}" ${ro}`);
  return L.map((b, n) => `<div class="hr-tramo">${c(b, n, 't', `<input % maxlength="80" value="${esc(b.t)}" aria-label="Texto del tramo">`)}${c(b, n, 'de', `<input type="month" % value="${esc(b.de)}" aria-label="Desde">`)}${c(b, n, 'a', `<input type="month" % value="${esc(b.a)}" aria-label="Hasta">`)}${c(b, n, 'e', `<select % aria-label="Tipo">${selOpts(HR_ETAPAS.map(e => ({ v: e[0], t: e[1] })), b.e)}</select>`)}${ro ? '' : `<button class="icon-btn" data-act="hrbardel" data-id="${esc(i.id)}" data-n="${n}" aria-label="Quitar tramo">×</button>`}</div>`).join('') + (ro ? '' : `<button class="btn sm" data-act="hrbaradd" data-id="${esc(i.id)}">${icon('plus', 13)}<span>Tramo</span></button>`);
}
function detalle(i) {
  const r = rutaDe(i), ro = edita(i) ? '' : 'readonly', at = atencionDe(i);
  const nuevo = k => r.nuevo.includes(k) ? `<div class="hr-nuevo"><span class="pill" style="--c:#CA5010">Texto nuevo</span>${ro ? '' : `<button class="lnk" data-act="hrusar" data-id="${esc(i.id)}" data-k="${k}">Usar</button>`}</div>` : '';
  const ajeno = k => ((AJENO[i.id] || {})[k] ? `<div class="hr-nuevo" role="alert">Otra persona guardó: «${esc(k === 'barras' ? (finDe(i, k).map(b => b.t).join(', ') || 'sin tramos') : finDe(i, k) || 'vacío')}». Si guardas, lo reemplazas.</div>` : '');
  const filas = HR_COLS.map(([k, t, max]) => { const v = valor(i, k); return `<tr><th scope="row">${t}</th><td class="hr-gen">${r.gen[k] ? esc(r.gen[k]) : '<span class="mut">—</span>'}${nuevo(k)}</td><td><textarea rows="${max > 80 ? 3 : 2}" data-chg="hrtxt" data-id="${esc(i.id)}" data-k="${k}" data-max="${max}" data-key="hr-${esc(i.id)}-${k}" aria-label="${t}: va a la lámina" ${ro}>${esc(v)}</textarea><small class="hr-n ${v.length > max ? 'neg' : 'mut'}">${v.length}/${max}</small>${ajeno(k)}</td></tr>`; }).join('');
  return `<section class="card"><header class="hr-cab" ${at ? `style="background:${esc(at.c)};color:#16161A"` : ''}><h2>${esc(i.titulo)}</h2><div class="hr-marca">${marcaHTML(i)}</div></header>
    <table class="hr-t"><thead><tr><th>Columna</th><th>Generado${r.genFecha ? ' · ' + esc(fmtD(r.genFecha)) : ''}</th><th>Va a la lámina</th></tr></thead><tbody>${filas}
    <tr><th scope="row">Línea de tiempo</th><td class="hr-gen">${barrasTx(r.gen.barras)}${nuevo('barras')}</td><td>${barrasEd(i)}${ajeno('barras')}</td></tr></tbody></table>
    <div class="chips" style="margin-top:10px">${ro ? '' : btn('Guardar', 'hrguardar', { cls: 'pri', d: { id: i.id } }) + btn('Volver a lo generado', 'hrusar', { d: { id: i.id } })}${btn('Copiar instrucciones', 'hrcopiar', { d: { id: i.id } })}${btn('Abrir ficha', 'ficha', { d: { id: i.id } })}</div></section>`;
}
Views.hojaruta = {
  render() {
    const srv = (0, ENLACES.cifrasHojaruta)(), titulo = () => pageHead('Hoja de ruta iniciativas prioritarias', 'Foco, estatus y línea de tiempo de cada prioridad.');
    if (srv && !(srv.d && srv.d.ids)) return titulo() + (srv.error ? `<div class="strip" role="alert">${icon('warn', 16)}<span>No se pudo leer: ${esc(srv.error)}</span>${btn('Reintentar', 'cifrasotra', { d: { v: 'hojaruta' } })}</div>` : `<div class="strip" role="status">${icon('spark', 16)}<span>Leyendo las prioritarias…</span></div>`);
    const L = srv ? hrOrdenar(srv.d.ids.map(byId).filter(Boolean)) : hrLista().filter(inArea), f = F('hr', { sel: '', d: {} }), sel = L.find(i => i.id === f.sel) || L[0];
    const otras = marca() && !srv ? scopeAll().filter(i => !i.prioritaria && isLive(i) && hrVigente(i)) : [];
    const mas = srv && srv.d.total > srv.d.ids.length ? `<p class="mut">Se muestran ${srv.d.ids.length} de ${srv.d.total} prioritarias.</p>` : '';
    const agregar = !marca() ? '' : srv ? `<input type="search" class="hr-add" list="dl-hradd" data-key="hradd" data-chg="hrbuscar" placeholder="+ Agregar iniciativa: escribe para buscar" aria-label="Agregar iniciativa" autocomplete="off"><datalist id="dl-hradd"></datalist>` : `<select class="hr-add" data-chg="hradd" aria-label="Agregar iniciativa">${selOpts([{ v: '', t: '+ Agregar iniciativa…' }, ...otras.map(i => ({ v: i.id, t: i.titulo }))], '')}</select>`;
    return titulo() +
      (L.length ? `<div class="chips hr-acc">${btn('Copiar instrucciones (todas)', 'hrcopiar', { ic: 'copy' })}${soloLectura() ? '' : btn('Pegar resultado', 'hrpegar', { ic: 'up' })}${btn('Ver lámina', 'hrlamina', { ic: 'slides' })}</div>` : '') +
      (L.length ? `<div class="hr-wrap"><section class="card hr-lista">${L.map((i, n) => { const [t, c] = estado(i), at = atencionDe(i), flecha = (s, tx, ic) => `<button class="icon-btn" data-act="hrmover" data-id="${esc(i.id)}" data-s="${s}" data-key="hrm${s}-${esc(i.id)}" title="${tx}" aria-label="${tx} ${esc(i.titulo)}" ${L[n + s] ? '' : 'disabled'}>${ic}</button>`; return `<div class="hr-fila"><button class="hr-item ${i.id === sel.id ? 'on' : ''}" data-act="hrsel" data-id="${esc(i.id)}"><i style="background:${at ? esc(at.c) : 'transparent'}"></i><span><b>${esc(i.titulo)}</b><small>${esc(at ? at.n : 'Sin nivel')}</small></span><span class="hr-ins"><em class="pill" style="--c:${c}">${t}</em>${frescura(i)}</span></button>${marca() && L.length > 1 ? `<span class="hr-mover">${flecha(-1, 'Subir', '▲')}${flecha(1, 'Bajar', '▼')}</span>` : ''}</div>`; }).join('')}${mas}${agregar}</section>${detalle(sel)}</div>`
        : `<div class="empty">${icon('flag', 28)}<p>Aún no hay iniciativas prioritarias.${marca() ? ' Agrega la primera.' : ' Las marca el rol Administra.'}</p>${agregar}</div>`);
  }
};
