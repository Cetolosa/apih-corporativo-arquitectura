// Propuestas, Propósito, Mi configuración, Personas, Presentaciones, Comité y Decisiones no piden las listas pesadas y se ven igual que con ellas.
const { chromium, launchOpts } = require('./_pw');
const URL = process.env.APIH_URL || 'http://localhost:8765/demo/index.html';
(async () => {
  const b = await chromium.launch(launchOpts), p = await b.newPage({ viewport: { width: 1440, height: 1000 } });
  await p.addInitScript(() => localStorage.setItem('apih_tour22', '1'));
  const errs = []; p.on('pageerror', e => errs.push(e.message));
  await p.goto(URL); await p.waitForTimeout(1500);
  if (!await p.evaluate(() => !!(DataService.svc && DataService.svc.paginas))) { console.log('OK vistas-sin-listas (no aplica: sin lectura por página)'); await b.close(); return; }
  const suyo = await p.evaluate(async () => { await cmdServidor('apih_guardar_iniciativa', { p_tipo: 'Propuesta', p_datos: { titulo: 'Propuesta de Quena', lider: 'Quena Persona', sponsor: 'Quena Persona', area: 'BISE', motivoAlta: 'prueba' } }); return St.ini.some(i => i.titulo === 'Propuesta de Quena'); });
  await p.evaluate(async () => { const ini = St.ini.find(i => i.titulo === 'Propuesta de Quena').id; await DataService.svc.rpc('apih_guardar_decision', { p_datos: { ini, titulo: 'Decisión de Quena', tipo: DEC_TIPOS[0], solicita: 'Quena Persona', limite: addD(hoy(), 9) } }); });
  if (!suyo) errs.push('sin propuesta de prueba');
  const reposo = async () => { await p.waitForTimeout(900); await p.evaluate(async () => { await DataService.resto; }); await p.waitForFunction(() => !/Cargando|Calculando/.test(document.getElementById('main').innerText), null, { timeout: 15000 }).catch(() => { }); await p.waitForTimeout(400); };
  for (const persona of [false, true]) for (const v of ['propuestas', 'proposito', 'miconfig', 'personas', 'presentaciones', 'comite', 'decisiones', 'admin:param', 'admin:not', 'admin:cat', 'admin:met', 'admin:usr', 'admin:sp']) {
    const t = [];
    for (const completo of [false, true]) {
      await p.goto(URL); await p.waitForFunction(() => window.DataService && DataService.svc && DataService.svc.paginas, null, { timeout: 30000 }); await p.waitForTimeout(500);
      if (completo) await p.evaluate(() => DataService.pedirListas());
      await p.evaluate(() => go('dashboard')); await p.waitForSelector('[data-chg="respG"]', { state: 'attached' });
      await p.evaluate(n => { const s = document.querySelector('[data-chg="respG"]'); s.value = n ? 'Quena Persona' : ''; s.dispatchEvent(new Event('change', { bubbles: true })); }, persona);
      await reposo(); await p.evaluate(v => { const [vista, tab] = v.split(':'); go(vista); if (tab) Acts.atab({ k: tab }); }, v); await reposo();
      t.push(await p.evaluate(() => document.getElementById('main').innerText.replace(/\s+/g, ' ').replace(/Último sync: [\d:]+/, '')));
      if (!completo && !await p.evaluate(() => DataService.sinListas)) errs.push(v + ' cargó las listas' + (persona ? ' (persona)' : ''));
    }
    const [l, c] = t; let j = 0; while (l[j] === c[j] && j < l.length) j++;
    if (l !== c) errs.push(v + (persona ? ' (persona)' : '') + ' «' + l.slice(j - 40, j + 80) + '» «' + c.slice(j - 40, j + 80) + '»');
  }
  console.log(errs.length ? 'FALLA vistas-sin-listas ' + errs.join('|') : 'OK vistas-sin-listas'); await b.close(); process.exit(errs.length ? 1 : 0);
})();
