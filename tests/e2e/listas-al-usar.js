// Con lectura por página las listas pesadas no se piden al abrir, ni al navegar, ni al releer: solo cuando una pantalla o acción las necesita.
const { chromium, launchOpts } = require('./_pw');
const URL = process.env.APIH_URL || 'http://localhost:8765/demo/index.html';
const PESADA = /lista=(?:eq\.)?APIH_(Hitos|Riesgos|Decisiones|Compromisos|Cambios)\b/i;
(async () => {
  const b = await chromium.launch(launchOpts), p = await b.newPage({ viewport: { width: 1440, height: 1000 } }); const errs = []; p.on('pageerror', e => errs.push(e.message));
  await p.addInitScript(() => localStorage.setItem('apih_tour22', '1'));
  const pedidas = []; p.on('request', q => { const u = decodeURIComponent(q.url()); if (PESADA.test(u)) pedidas.push(u); });
  await p.goto(URL); await p.waitForTimeout(1500);
  if (!await p.evaluate(() => !!(DataService.svc && DataService.svc.paginas))) { console.log('OK listas-al-usar (no aplica: sin lectura por página)'); await b.close(); return; }
  await p.evaluate(async () => {
    const r = await cmdServidor('apih_guardar_iniciativa', { p_tipo: 'Proyecto', p_datos: { titulo: 'Al usar', lider: miUsuario(), area: 'BISE', motivoAlta: 'prueba', inicioPlan: addD(hoy(), -30), finPlan: addD(hoy(), 60) } });
    const ini = r.id || St.ini.find(i => i.titulo === 'Al usar').id;
    await DataService.svc.rpc('apih_guardar_hito', { p_datos: { ini, nombre: 'Hito al usar', fecha: addD(hoy(), 3), resp: miUsuario() } });
  });
  await p.reload(); await p.waitForTimeout(2500);
  const r = {};
  pedidas.length = 0; await p.reload(); await p.waitForTimeout(2500);
  r.abreSinListas = !pedidas.length && await p.evaluate(() => DataService.sinListas);
  for (const v of ['hitos', 'riesgos', 'roadmap', 'analisis', 'dashboard']) { await p.evaluate(v => go(v), v); await p.waitForTimeout(700); }
  await p.evaluate(async () => { await DataService.refresh(false, true); await DataService.resto; }); await p.waitForTimeout(700);
  r.navegaSinListas = !pedidas.length;
  r.campanaYPanel = await p.evaluate(() => !document.querySelector('#panel').textContent.includes('Cargando'));
  // una acción que las necesita: las pide una vez, se ejecuta sola y desde ahí las relecturas las incluyen
  await p.evaluate(() => { const b = document.createElement('button'); b.dataset.act = 'resumen'; b.id = 'probar'; document.getElementById('main').appendChild(b); b.click(); });
  r.accionSeEjecuta = await p.waitForFunction(() => !!document.querySelector('#modal, .modal'), null, { timeout: 10000 }).then(() => true, () => false);
  r.llegan = pedidas.length === 5 && await p.evaluate(() => !DataService.sinListas && St.hitos.some(h => h.nombre === 'Hito al usar'));
  await p.evaluate(async () => { await DataService.refresh(false, true); await DataService.resto; });
  r.seMantienen = await p.evaluate(() => !DataService.sinListas && St.hitos.length > 0);
  // y una pantalla que las necesita, desde cero
  await p.reload(); await p.waitForTimeout(2000); pedidas.length = 0;
  await p.evaluate(() => { go('admin'); Acts.atab({ k: 'dat' }); });   // Datos y exportación sí las usa
  r.vista = await p.waitForFunction(() => !DataService.sinListas && !document.querySelector('#esperaListas'), null, { timeout: 10000 }).then(() => true, () => false) && pedidas.length === 5;
  const ok = !errs.length && Object.values(r).every(v => v === true);
  console.log(ok ? 'OK listas-al-usar' : 'FALLA listas-al-usar ' + Object.keys(r).filter(k => r[k] !== true).join(',') + ' ' + errs.join('|')); await b.close(); process.exit(ok ? 0 : 1);
})().catch(e => { console.log('FALLA listas-al-usar ' + e.message.replace(/\n/g, ' | ').slice(0, 600)); process.exit(1); });
