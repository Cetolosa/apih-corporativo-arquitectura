// Pantallas con lectura por página (servidor con apih_lista_*): piden solo lo que muestran. Sin esa capacidad, la prueba no aplica.
const { chromium, launchOpts } = require('./_pw');
const URL = process.env.APIH_URL || 'http://localhost:8765/demo/index.html';
(async () => {
  const b = await chromium.launch(launchOpts), p = await b.newPage({ viewport: { width: 1280, height: 900 } }); const errs = []; p.on('pageerror', e => errs.push(e.message));
  await p.addInitScript(() => localStorage.setItem('apih_tour22', '1'));
  const pide = []; p.on('request', r => { const m = r.url().match(/comandos\/(apih_lista_\w+)/); if (m) pide.push({ c: m[1], f: (r.postDataJSON() || {}).p_filtros || {} }); });
  await p.goto(URL); await p.waitForTimeout(1500);
  if (!await p.evaluate(() => !!(DataService.svc && DataService.svc.paginas))) { console.log('OK paginas (no aplica: sin lectura por página)'); await b.close(); return; }
  const r = {};
  const ini = await p.evaluate(async () => (await cmdServidor('apih_guardar_iniciativa', { p_tipo: 'Proyecto', p_datos: { titulo: 'Paginada', lider: miUsuario(), area: 'BISE', motivoAlta: 'prueba', inicioPlan: hoy(), finPlan: addD(hoy(), 200) } })).id);
  await p.evaluate(async ini => { for (let k = 0; k < 105; k++) await DataService.svc.rpc('apih_guardar_hito', { p_datos: { ini, nombre: 'Entrega ' + String(k).padStart(3, '0'), fecha: addD(hoy(), 10 + k) } }); await DataService.refresh(false, true); }, ini);
  await p.evaluate(() => go('hitos')); await p.waitForFunction(() => document.querySelectorAll('tr[data-t="hito"]').length === 100);
  r.primera = pide.some(x => x.c === 'apih_lista_hitos');
  await p.click('[data-act="pagmas"]'); await p.waitForFunction(() => document.querySelectorAll('tr[data-t="hito"]').length > 100);
  r.mas = true;
  await p.fill('input[data-key="h-q"]', 'Entrega 104'); await p.press('input[data-key="h-q"]', 'Tab'); await p.waitForFunction(() => document.querySelectorAll('tr[data-t="hito"]').length === 1);
  r.busca = pide.at(-1).f.q === 'Entrega 104';
  const id = await p.evaluate(() => document.querySelector('tr[data-t="hito"]').dataset.id);
  await p.click('tr[data-t="hito"] input[type="checkbox"]'); await p.waitForFunction(() => /Completado/.test((document.querySelector('tr[data-t="hito"] .pill') || {}).textContent || ''), null, { timeout: 10000 });
  r.guarda = await p.evaluate(id => St.hitos.find(h => h.id === id).completado === true, id);
  const ok = !errs.length && Object.values(r).every(Boolean);
  console.log(ok ? 'OK paginas' : 'FALLA paginas ' + JSON.stringify(r) + ' ' + errs.join('|')); await b.close(); process.exit(ok ? 0 : 1);
})().catch(e => { console.log('FALLA paginas ' + e.message); process.exit(1); });
