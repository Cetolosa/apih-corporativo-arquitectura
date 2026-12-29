// Con filtro por persona, el panel y la ficha piden solo lo de su iniciativa y se ven igual que con las listas.
const { chromium, launchOpts } = require('./_pw');
const URL = process.env.APIH_URL || 'http://localhost:8765/demo/index.html';
const PESADA = /lista=(?:eq\.)?APIH_(Hitos|Riesgos|Decisiones|Compromisos|Cambios)\b/i;
(async () => {
  const b = await chromium.launch(launchOpts), p = await b.newPage({ viewport: { width: 1440, height: 1000 } });
  await p.addInitScript(() => localStorage.setItem('apih_tour22', '1'));
  const errs = []; p.on('pageerror', e => errs.push(e.message));
  const pedidas = []; p.on('request', q => { const u = decodeURIComponent(q.url()); if (PESADA.test(u)) pedidas.push(u); });
  await p.goto(URL); await p.waitForTimeout(1500);
  if (!await p.evaluate(() => !!(DataService.svc && DataService.svc.paginas))) { console.log('OK persona-panel (no aplica: sin lectura por página)'); await b.close(); return; }
  await p.evaluate(async () => {
    const yo = miUsuario(), Q = 'Quena Persona', g = (c, a) => DataService.svc.rpc(c, a);
    const alta = async (titulo, lider) => { await cmdServidor('apih_guardar_iniciativa', { p_tipo: 'Proyecto', p_datos: { titulo, lider, area: 'BISE', motivoAlta: 'prueba', inicioPlan: addD(hoy(), -60), finPlan: addD(hoy(), 60), presupuesto: 1000000 } }); return St.ini.find(i => i.titulo === titulo).id; };
    const a = await alta('Lidera Quena', Q), b = await alta('Hito de Quena', yo), c = await alta('Riesgo de Quena', yo), d = await alta('Sin Quena', yo);
    for (const [ini, hr, rd] of [[a, yo, yo], [b, Q, yo], [c, yo, Q], [d, yo, yo]]) {
      await g('apih_guardar_hito', { p_datos: { ini, nombre: 'Hito ' + ini, fecha: addD(hoy(), -2), resp: hr } });
      await g('apih_guardar_riesgo', { p_datos: { ini, desc: 'Riesgo ' + ini, prob: 3, imp: 3, dueno: rd } });
      await g('apih_guardar_decision', { p_datos: { ini, titulo: 'Decision ' + ini, tipo: 'Acelerar', solicita: yo, limite: addD(hoy(), -1) } });
      await g('apih_guardar_compromiso', { p_datos: { ini, texto: 'Comp ' + ini, resp: hr, de: yo, limite: addD(hoy(), -1) } });
      await g('apih_comentar', { p_ini: ini, p_texto: 'Nota ' + ini });
      await g('apih_solicitar_cambio', { p_ini: ini, p_tipo: 'Alcance', p_desc: 'Cambio ' + ini, p_motivo: 'prueba' });
    }
  });
  const recargar = async () => { await p.goto(URL); await p.waitForFunction(() => window.DataService && DataService.svc && DataService.svc.paginas, null, { timeout: 30000 }); await p.waitForTimeout(500); await p.evaluate(() => go('dashboard')); await p.waitForFunction(() => document.querySelector('[data-chg="respG"]'), null, { timeout: 30000 }); };
  const reposo = async () => { await p.waitForTimeout(900); await p.evaluate(async () => { await DataService.resto; }); await p.waitForFunction(() => !/Cargando|Calculando/.test(document.getElementById('main').innerText), null, { timeout: 30000 }).catch(() => { }); await p.waitForTimeout(300); };
  const elegir = async () => { await p.evaluate(() => { const s = document.querySelector('[data-chg="respG"]'); s.value = 'Quena Persona'; s.dispatchEvent(new Event('change', { bubbles: true })); }); await reposo(); };
  const r = {};
  // panel y ficha con la persona filtrada: piden solo lo de esa iniciativa
  const panel = () => p.evaluate(() => ['main', 'panel'].map(k => (k === 'main' && UI.view !== 'ficha') || (k === 'panel' && UI.view === 'ficha') ? '' : document.getElementById(k).innerText.replace(/\s+/g, ' ')).join(' | '));
  const abrir = async (que, completo) => {
    await recargar(); if (completo) await p.evaluate(() => DataService.pedirListas()); await elegir(); pedidas.length = 0;
    await p.evaluate(que => { const id = St.ini.find(i => i.titulo === 'Hito de Quena').id; if (que === 'ficha') Acts.ficha({ id }); else selectEntity('ini', id, que); }, que);
    await p.waitForTimeout(500); await reposo(); await p.waitForFunction(() => document.getElementById('app').classList.contains('nopanel') || UI.view === 'ficha' || !/Cargando/.test(document.getElementById('panel').textContent), null, { timeout: 15000 }); return panel();
  };
  for (const que of ['resumen', 'hitos', 'riesgos', 'ficha']) {
    const l = await abrir(que); const sin = !pedidas.length && await p.evaluate(() => DataService.sinListas), c = await abrir(que, true);
    r['panel_' + que] = sin && l === c; if (l !== c) { let j = 0; while (l[j] === c[j]) j++; errs.push(que + ' «' + l.slice(j - 40, j + 80) + '» «' + c.slice(j - 40, j + 80) + '»'); }
  }
  const ok = !errs.length && Object.values(r).every(v => v === true);
  console.log(ok ? 'OK persona-panel' : 'FALLA persona-panel ' + Object.keys(r).filter(k => r[k] !== true).join(',') + ' ' + errs.join('|')); await b.close(); process.exit(ok ? 0 : 1);
})().catch(e => { console.log('FALLA persona-panel ' + e.message.replace(/\n/g, ' | ').slice(0, 600)); process.exit(1); });
