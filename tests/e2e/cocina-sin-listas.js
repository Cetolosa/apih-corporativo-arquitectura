// Mi cocina se ve igual sin las listas completas que con ellas, trayendo solo lo de los proyectos propios y los compromisos propios.
const { chromium, launchOpts } = require('./_pw');
const URL = process.env.APIH_URL || 'http://localhost:8765/demo/index.html';
const PESADA = /lista=(?:eq\.)?APIH_(Hitos|Riesgos|Decisiones|Compromisos|Cambios|Bitacora)\b/i;
(async () => {
  const b = await chromium.launch(launchOpts), p = await b.newPage({ viewport: { width: 1440, height: 1000 } }); const errs = []; p.on('pageerror', e => errs.push(e.message));
  await p.addInitScript(() => localStorage.setItem('apih_tour22', '1'));
  const pedidas = []; p.on('request', q => { const u = decodeURIComponent(q.url()); if (PESADA.test(u)) pedidas.push(u); });
  await p.goto(URL); await p.waitForTimeout(1500);
  if (!await p.evaluate(() => !!(DataService.svc && DataService.svc.paginas))) { console.log('OK cocina-sin-listas (no aplica: sin lectura por página)'); await b.close(); return; }
  await p.evaluate(async () => {
    const yo = miUsuario(), g = (c, a) => DataService.svc.rpc(c, a), alta = async (titulo, lider) => {
      await cmdServidor('apih_guardar_iniciativa', { p_tipo: 'Proyecto', p_datos: { titulo, lider, sponsor: yo, area: 'BISE', motivoAlta: 'prueba', inicioPlan: addD(hoy(), -60), finPlan: addD(hoy(), 60), presupuesto: 1000000 } });
      return St.ini.find(i => i.titulo === titulo).id;
    };
    const a = await alta('Cocina propia uno', yo), b = await alta('Cocina propia dos', yo), otro = await alta('Cocina ajena', 'Otra persona');
    for (const ini of [a, b, otro]) {
      await g('apih_guardar_hito', { p_datos: { ini, nombre: 'Hito vencido ' + ini, fecha: addD(hoy(), -2) } });
      await g('apih_guardar_hito', { p_datos: { ini, nombre: 'Hito cumplido ' + ini, fecha: addD(hoy(), -3), completado: true, fechaReal: addD(hoy(), -1) } });
      await g('apih_guardar_riesgo', { p_datos: { ini, desc: 'Riesgo ' + ini, prob: 3, imp: 3, fRev: addD(hoy(), -2) } });
      await g('apih_guardar_compromiso', { p_datos: { ini, texto: 'Me lo asignaron ' + ini, resp: yo, de: 'Otra persona', limite: addD(hoy(), -1) } });
      await g('apih_guardar_compromiso', { p_datos: { ini, texto: 'Cumplido ' + ini, resp: yo, de: yo, limite: addD(hoy(), -1), estado: 'Cumplido', fechaReal: hoy() } });
      await g('apih_solicitar_cambio', { p_ini: ini, p_tipo: 'Alcance', p_desc: 'Cambio ' + ini, p_motivo: 'prueba', p_impacto: '', p_fnue: null, p_pnue: 0 });
    }
    const ed = 'Editor de prueba', suya = async titulo => {
      await cmdServidor('apih_guardar_iniciativa', { p_tipo: 'Proyecto', p_datos: { titulo, lider: ed, sponsor: yo, area: 'Área de prueba', motivoAlta: 'prueba', inicioPlan: addD(hoy(), -60), finPlan: addD(hoy(), 60), presupuesto: 1000000 } });
      const ini = St.ini.find(i => i.titulo === titulo).id;
      await g('apih_guardar_hito', { p_datos: { ini, nombre: 'Hito del editor ' + ini, fecha: addD(hoy(), -2) } });
      await g('apih_guardar_riesgo', { p_datos: { ini, desc: 'Riesgo del editor ' + ini, prob: 3, imp: 3, fRev: addD(hoy(), -2) } });
      await g('apih_guardar_compromiso', { p_datos: { ini, texto: 'Para el editor ' + ini, resp: ed, de: yo, limite: addD(hoy(), -1) } });
    };
    await suya('Cocina del editor');
    cfgSet(yo, { sem: Object.assign({}, semOf(), { visita: addD(hoy(), -10) + 'T08:00' }) });
  });
  const reposo = async () => { await p.waitForTimeout(900); await p.evaluate(async () => { await DataService.resto; }); await p.waitForFunction(() => !/Cargando|Calculando/.test(document.getElementById('main').innerText), null, { timeout: 30000 }); await p.waitForTimeout(300); };
  const ir = async v => { await p.evaluate(v => go(v), v); await reposo(); };
  const foto = async () => {
    const out = {};
    for (const t of ['sem', 'his', 'ins', 'gal']) { await p.click(`#main [data-act="cielotab"][data-k="${t}"]`); await reposo(); out[t] = (await p.evaluate(() => document.getElementById('main').innerText)).replace(/\s+/g, ' '); }
    await p.click('#main [data-act="cielotab"][data-k="sem"]'); await reposo();
    out.textos = await p.evaluate(() => { const yo = miUsuario(); let rep = ''; const M = Modal.open; Modal.open = o => { rep = o.body; }; Acts.semrep(); Modal.open = M; return rep + hisTxt(yo, '12m'); });
    return out;
  };
  // El servidor de pruebas calcula siempre todo: aquí se recorta como lo hace Azure SQL (lo pedido y lo propio), para probar de verdad la pantalla
  const lideres = await p.evaluate(() => Object.fromEntries(St.ini.map(i => [i.id, i.lider])));
  let recortadas = 0, parciales = 0;
  await p.route('**/{comandos,rpc}/apih_cielo', async route => {
    const pide = (route.request().postDataJSON() || {}).p_filtros, res = await route.fetch(), j = await res.json();
    const c = j && j.data !== undefined ? j.data : j;
    if (pide && pide.inis && c && c.proy) {
      if (Object.keys(c.proy).length < Object.keys(lideres).length) parciales++;
      const yo = (c.yo || {}).nombre, ids = new Set([...pide.inis, ...Object.keys(lideres).filter(i => lideres[i] === yo)]);
      for (const k of ['proy', 'hist', 'impecables', 'pasos']) for (const id of Object.keys(c[k] || {})) if (!ids.has(id)) { delete c[k][id]; recortadas++; }
    }
    await route.fulfill({ response: res, json: j });
  });
  // la referencia es el cálculo completo, con las listas
  const referencia = async () => { await p.evaluate(async () => { await DataService.pedirListas(); CALC.cielo = await DataService.svc.rpc('apih_cielo', {}); render(); }); };
  await p.reload(); await p.waitForTimeout(2500); pedidas.length = 0;
  await ir('cielo'); const liviana = await foto(); const sinPedir = !pedidas.length && await p.evaluate(() => DataService.sinListas);
  if (pedidas.length) errs.push('pidió ' + pedidas[0]);
  await p.reload(); await p.waitForTimeout(2500); await referencia();
  await ir('cielo'); const completa = await foto();
  const r = { sinListas: sinPedir, conContenido: liviana.sem.includes('Cocina propia uno') && /Hito vencido/.test(liviana.sem) && /Hito cumplido/.test(liviana.textos) };
  for (const k of Object.keys(completa)) { r[k] = liviana[k] === completa[k]; if (!r[k]) { let j = 0; while (liviana[k][j] === completa[k][j]) j++; errs.push(k + ' LIVIANA «' + liviana[k].slice(j - 60, j + 120) + '» COMPLETA «' + completa[k].slice(j - 60, j + 120) + '»'); } }
  // con el filtro «Responsable» (la propia persona y otra) también se ve igual sin las listas
  const elegir = async n => { await p.evaluate(n => { const s = document.querySelector('[data-chg="respG"]'); s.value = n; s.dispatchEvent(new Event('change', { bubbles: true })); }, n); await reposo(); };
  for (const n of [await p.evaluate(() => miUsuario()), 'Otra persona']) {
    const con = {};
    for (const modo of ['liviana', 'completa']) {
      await p.reload(); await p.waitForTimeout(2500); if (modo === 'completa') await referencia();
      await ir('cielo'); pedidas.length = 0; await elegir(n); con[modo] = await foto();
      if (modo === 'liviana') r['sinListas ' + n] = !pedidas.length && await p.evaluate(n => DataService.sinListas && respSel() === n, n);
    }
    for (const k of Object.keys(con.completa)) { const l = con.liviana[k], c = con.completa[k]; r[n + ' ' + k] = l === c; if (l !== c) { let j = 0; while (l[j] === c[j]) j++; errs.push(n + ' ' + k + ' LIVIANA «' + l.slice(j - 60, j + 120) + '» COMPLETA «' + c.slice(j - 60, j + 120) + '»'); } }
  }
  // con «Ver como» (lo resuelve el servidor) también se ve igual sin las listas
  const como = {};
  for (const modo of ['liviana', 'completa']) {
    await p.reload(); await p.waitForTimeout(2500);
    await p.evaluate(async () => { await Acts.vercomo({ n: 'Editor de prueba' }); }); await p.waitForTimeout(1500);
    if (modo === 'completa') await referencia();
    pedidas.length = 0; await ir('cielo'); como[modo] = await foto();
    if (modo === 'liviana') { r['sinListas vercomo'] = !pedidas.length && await p.evaluate(() => DataService.sinListas && miUsuario() === 'Editor de prueba'); if (pedidas.length) errs.push('vercomo pidió ' + pedidas[0]); }
    await p.evaluate(async () => { await Acts.vercomo({ n: '' }); }); await p.waitForTimeout(800);
  }
  r.vercomoContenido = como.completa.sem.includes('Cocina del editor') && /Hito del editor/.test(como.completa.sem);
  for (const k of Object.keys(como.completa)) { const l = como.liviana[k], c = como.completa[k]; r['vercomo ' + k] = l === c; if (l !== c) { let j = 0; while (l[j] === c[j]) j++; errs.push('vercomo ' + k + ' LIVIANA «' + l.slice(j - 60, j + 120) + '» COMPLETA «' + c.slice(j - 60, j + 120) + '»'); } }
  // ficha de un proyecto ajeno: sus pasos se piden al dibujarla
  const otros = {};
  for (const modo of ['liviana', 'completa']) {
    await p.reload(); await p.waitForTimeout(2500); if (modo === 'completa') await referencia();
    await ir('proyectos');
    const ajeno = await p.evaluate(() => St.ini.find(i => i.titulo === 'Cocina ajena').id);
    await p.evaluate(id => Acts.sel({ t: 'ini', id }), ajeno); await reposo();
    await p.evaluate(id => pasosDe(byId(id)), ajeno); await reposo();   // el primer uso lo pide; llega y se redibuja
    otros[modo] = await p.evaluate(id => ({ pasos: pasosDe(byId(id)).map(x => x.k).join('|'), panel: (document.getElementById('panel') || document.body).innerText.replace(/\s+/g, ' ') }), ajeno);
  }
  r.pasosAjeno = otros.liviana.pasos === otros.completa.pasos && otros.completa.pasos.length > 0;
  r.panelAjeno = otros.liviana.panel === otros.completa.panel;
  if (!r.pasosAjeno || !r.panelAjeno) { const l = JSON.stringify(otros.liviana), c = JSON.stringify(otros.completa); let k = 0; while (l[k] === c[k]) k++; errs.push('ficha LIVIANA ' + l.slice(k - 80, k + 120) + ' COMPLETA ' + c.slice(k - 80, k + 120)); }
  r.recortado = recortadas > 0 || parciales > 0;   // lo recorta la prueba o ya lo devolvió recortado el servidor
  r.salon = /Salón de chefs \d+ de [1-9]/.test(liviana.sem);
  if (!r.salon) errs.push('salón «' + liviana.sem.slice(liviana.sem.indexOf('Salón'), liviana.sem.indexOf('Salón') + 120) + '»');
  const ok = !errs.length && Object.values(r).every(v => v === true);
  console.log(ok ? 'OK cocina-sin-listas' : 'FALLA cocina-sin-listas ' + Object.keys(r).filter(k => r[k] !== true).join(',') + ' ' + errs.join('|')); await b.close(); process.exit(ok ? 0 : 1);
})().catch(e => { console.log('FALLA cocina-sin-listas ' + e.message.replace(/\n/g, ' | ').slice(0, 600)); process.exit(1); });
