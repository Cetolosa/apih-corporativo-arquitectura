// Tablero por fase y Fases piden solo lo de las iniciativas que muestran, y se ven igual que con las listas completas.
const { chromium, launchOpts } = require('./_pw');
const URL = process.env.APIH_URL || 'http://localhost:8765/demo/index.html';
const PESADA = /lista=(?:eq\.)?APIH_(Hitos|Riesgos|Decisiones|Compromisos|Cambios)\b/i;
(async () => {
  const b = await chromium.launch(launchOpts), p = await b.newPage({ viewport: { width: 1440, height: 1000 } });
  await p.addInitScript(() => localStorage.setItem('apih_tour22', '1'));
  const errs = []; p.on('pageerror', e => errs.push(e.message));
  const pedidas = []; p.on('request', q => { const u = decodeURIComponent(q.url()); if (PESADA.test(u)) pedidas.push(u); });
  await p.goto(URL); await p.waitForTimeout(1500);
  if (!await p.evaluate(() => !!(DataService.svc && DataService.svc.paginas))) { console.log('OK cartera-sin-listas (no aplica: sin lectura por página)'); await b.close(); return; }
  const suya = await p.evaluate(async () => {
    const yo = miUsuario(), g = (c, a) => DataService.svc.rpc(c, a);
    const alta = async (titulo, lider) => { await cmdServidor('apih_guardar_iniciativa', { p_tipo: 'Proyecto', p_datos: { titulo, lider, area: 'BISE', motivoAlta: 'prueba', inicioPlan: addD(hoy(), -60), finPlan: addD(hoy(), 60) } }); return St.ini.find(i => i.titulo === titulo).id; };
    const a = await alta('Lidera Quena', 'Quena Persona'), b = await alta('De otra persona', yo);
    for (const ini of [a, b]) {
      for (const n of [-10, 4, 30]) await g('apih_guardar_hito', { p_datos: { ini, nombre: 'Hito ' + ini + ' ' + n, fecha: addD(hoy(), n), resp: yo } });
      await g('apih_guardar_riesgo', { p_datos: { ini, desc: 'Riesgo ' + ini, prob: 4, imp: 4, mit: 'Plan', dueno: yo, fRev: addD(hoy(), 10) } });
    }
    return a;
  });
  const reposo = async () => { await p.waitForTimeout(700); await p.evaluate(async () => { await DataService.resto; }); await p.waitForFunction(() => !/Cargando|Calculando/.test(document.getElementById('main').innerText), null, { timeout: 15000 }).catch(() => { }); await p.waitForTimeout(300); };
  const texto = () => p.evaluate(() => document.getElementById('main').innerText.replace(/\s+/g, ' ').trim());
  const ver = async ([vista, tab, persona], completo) => {
    await p.goto(URL); await p.waitForFunction(() => window.DataService && DataService.svc && DataService.svc.paginas, null, { timeout: 30000 }); await p.waitForTimeout(500);
    if (completo) await p.evaluate(() => DataService.pedirListas());
    await p.evaluate(() => go('dashboard')); await p.waitForSelector('[data-chg="respG"]', { state: 'attached' });
    await p.evaluate(n => { const s = document.querySelector('[data-chg="respG"]'); if (s.value !== n) { s.value = n; s.dispatchEvent(new Event('change', { bubbles: true })); } }, persona ? 'Quena Persona' : '');
    await reposo(); pedidas.length = 0;
    await p.evaluate(v => go(v), vista); await reposo();
    if (tab) { await p.click(`#main [data-act="fztab"][data-k="${tab}"]`); await reposo(); }
    if (vista === 'fases' && tab) { await p.evaluate(id => { const s = document.querySelector('#main select[data-f="id"]'); s.value = id; s.dispatchEvent(new Event('change', { bubbles: true })); }, suya); await reposo(); }
    return texto();
  };
  const r = {};
  for (const caso of [['proyectos'], ['proyectos', null, true], ['fases'], ['fases', null, true], ['fases', 'linea'], ['fases', 'tablero'], ['fases', 'riesgos']]) {
    const nombre = caso.filter(Boolean).join('_'), l = await ver(caso), sin = !pedidas.length && await p.evaluate(() => DataService.sinListas), c = await ver(caso, true);
    r[nombre] = sin && l === c;
    if (!sin) errs.push(nombre + ' cargó las listas');
    if (l !== c) { let j = 0; while (l[j] === c[j]) j++; errs.push(nombre + ' «' + l.slice(j - 40, j + 80) + '» «' + c.slice(j - 40, j + 80) + '»'); }
  }
  const ok = !errs.length && Object.values(r).every(v => v === true);
  console.log(ok ? 'OK cartera-sin-listas' : 'FALLA cartera-sin-listas ' + Object.keys(r).filter(k => r[k] !== true).join(',') + ' ' + errs.join('|')); await b.close(); process.exit(ok ? 0 : 1);
})().catch(e => { console.log('FALLA cartera-sin-listas ' + e.message.replace(/\n/g, ' | ').slice(0, 600)); process.exit(1); });
