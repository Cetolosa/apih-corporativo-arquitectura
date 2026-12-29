// Exportar CSV sin las listas cargadas: el archivo sale igual que con ellas y la pantalla queda sin cargarlas.
const { chromium, launchOpts } = require('./_pw'); const fs = require('fs');
const URL = process.env.APIH_URL || 'http://localhost:8765/demo/index.html';
(async () => {
  const b = await chromium.launch(launchOpts), p = await b.newPage({ viewport: { width: 1440, height: 1000 }, acceptDownloads: true }); const errs = []; p.on('pageerror', e => errs.push(e.message));
  await p.addInitScript(() => localStorage.setItem('apih_tour22', '1'));
  const listo = () => p.waitForFunction(() => !!(DataService.svc && DataService.snap && !CALC.previo && !CALC.pend), null, { timeout: 30000 });
  await p.goto(URL); await p.waitForTimeout(1500); await listo();
  if (!await p.evaluate(() => !!DataService.svc.paginas)) { console.log('OK csv-sin-listas (no aplica: sin lectura por página)'); await b.close(); return; }
  await p.evaluate(async () => { await DataService.pedirListas(); const H = hoy(), me = miUsuario();
    St.ini.push({ id: 'PRJ-778', tipo: 'Proyecto', titulo: 'Exportable', fase: 'Ejecución', estado: 'En curso', rag: 'Verde', prioridad: 'Alta', lider: me, area: 'BISE', avance: 40, presupuesto: 10, creada: addD(H, -60), actualizada: H, inicioPlan: addD(H, -60), finPlan: addD(H, 90), est: [], tags: [], deps: [], hist: [] });
    St.hitos.push({ id: 'HIT-781', ini: 'PRJ-778', nombre: 'Vencido', fase: 'Ejecución', fecha: addD(H, -10), completado: false, resp: me });
    St.riesgos.push({ id: 'RSK-781', ini: 'PRJ-778', desc: 'Riesgo de prueba', imp: 4, prob: 4, dueno: me, estado: 'Abierto' });
    await sembrarSt(); });
  const bajar = async (vista, act) => {
    await p.evaluate(v => go(v), vista); await p.waitForSelector('[data-act="' + act + '"]', { state: 'attached', timeout: 15000 }); await p.waitForTimeout(800);
    const [dl] = await Promise.all([p.waitForEvent('download', { timeout: 20000 }).catch(() => null), p.evaluate(a => document.querySelector('[data-act="' + a + '"]').click(), act)]);
    return dl ? fs.readFileSync(await dl.path(), 'utf8') : null;
  };
  const casos = [['riesgos', 'riskcsv'], ['hitos', 'hitocsv'], ['roadmap', 'roadcsv'], ['capacidad', 'capcsv'], ['personas', 'perscsv']], con = {};
  for (const [v, a] of casos) con[a] = await bajar(v, a);
  // sin la última vista guardada: con ella se abre cargando todo
  await p.evaluate(() => new Promise(f => { const r = indexedDB.deleteDatabase('apih_vista'); r.onsuccess = r.onerror = r.onblocked = () => f(); }));
  await p.reload(); await p.waitForTimeout(1500); await listo();
  for (const [v, a] of casos) {
    const sin = await bajar(v, a);
    if (!sin || sin !== con[a]) errs.push(a + (sin ? ' difiere: ' + JSON.stringify([sin.slice(0, 300), (con[a] || '').slice(0, 300)]) : ' sin descarga'));
  }
  if (!await p.evaluate(() => DataService.sinListas)) errs.push('quedaron las listas cargadas (o no se partió sin ellas)');
  console.log(errs.length ? 'FALLA csv-sin-listas ' + errs.join(' | ') : 'OK csv-sin-listas'); await b.close(); process.exit(errs.length ? 1 : 0);
})().catch(e => { console.log('FALLA csv-sin-listas ' + e.message.replace(/\n/g, ' | ').slice(0, 600)); process.exit(1); });
