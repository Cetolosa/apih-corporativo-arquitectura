// «Finalizado» (estado definitivo desde Cierre) y Mi cocina con proyectos en Cierre «En curso»
const { chromium, launchOpts } = require('./_pw');
const URL = process.env.APIH_URL || 'http://localhost:8765/demo/index.html';
(async () => {
  const b = await chromium.launch(launchOpts); const p = await b.newPage({ viewport: { width: 1440, height: 1000 } });
  await p.addInitScript(() => localStorage.setItem('apih_tour22', '1')); const errs = []; p.on('pageerror', e => errs.push(e.message));
  await p.goto(URL); await p.waitForTimeout(1500);
  const r = {};
  await p.evaluate(() => {
    celebrar = () => {}; UI.uiOv = 'pro'; const me = miUsuario(), H = hoy(), mk = (id, o) => Object.assign({ id, legacy: '', tipo: 'Proyecto', titulo: id, area: 'BISE', lider: me, estado: 'En curso', fase: 'Ejecución', rag: 'Verde', prioridad: 'Media', moneda: 'CLP', avance: 40, creada: addD(H, -400), faseDesde: addD(H, -100), origen: 'importación', est: [], hist: [[addD(H, -50), 40]], tags: [], deps: [], rec: null, folio: '', oc: '', ahorroReal: 0, inicioReal: addD(H, -300), inicioPlan: addD(H, -300), finPlan: addD(H, 100), propuestaOrigen: null, estadoMotivo: '', estadoRev: null, gastado: 0, proyecto: null, actualizada: addD(H, -1), michelin: [], logros: '', proximos: '', issue: '' }, o);
    [['PRJ-901', 'Alfa', 'En curso'], ['PRJ-902', 'Beta', 'Pausado']].forEach(([id, n, e]) => {
      St.ini.push(mk(id, { titulo: 'Proyecto ' + n, fase: 'Cierre', estado: e, avance: 100 }));
    });
  });
  await p.evaluate(async () => { await sembrarSt(); await DataService.refresh(false, true); render(); }); await p.waitForTimeout(400);
  const cocina = async () => { await p.evaluate(() => { UI.view = 'cielo'; F('cielo', {}).tab = 'sem'; render(); }); await p.waitForTimeout(500); return p.evaluate(() => proyActivos(miUsuario()).map(i => i.id)); };
  const a = await cocina(); r.cierreEnCurso = a.includes('PRJ-901'); r.pausadoFuera = !a.includes('PRJ-902');
  await p.evaluate(() => Acts.ficha({ id: 'PRJ-901' })); await p.waitForTimeout(700);
  r.franja = await p.$eval('#main .pa-go', e => /Para finalizar/.test(e.textContent) && /Finalizar proyecto/.test(e.textContent));
  if (process.env.CAPTURA) await p.screenshot({ path: process.env.CAPTURA });
  await p.click('#main .pa-go [data-pre="e:Finalizado"]'); await p.waitForTimeout(700);
  r.dialogo = await p.$eval('#et_acc', e => e.value === 'e:Finalizado');
  const fz = await p.$('#et_force'); if (fz) { await fz.check(); await p.fill('#et_fmot', 'prueba'); }
  await p.click('#modal [data-act="etapago"]');
  await p.waitForFunction(() => byId('PRJ-901').estado === 'Finalizado', null, { timeout: 5000 }).catch(() => { });
  r.estado = await p.evaluate(() => byId('PRJ-901').estado);
  await p.waitForTimeout(500);
  r.sinBoton = await p.$$eval('#main .pa-go [data-act="etapa"]', x => x.length === 0);
  r.saleDeCocina = !(await cocina()).includes('PRJ-901');
  r.errores = errs; console.log(JSON.stringify(r, null, 1));
  const ok = r.cierreEnCurso && r.pausadoFuera && r.franja && r.dialogo && r.estado === 'Finalizado' && r.sinBoton && r.saleDeCocina && !errs.length;
  console.log(ok ? 'OK cierre1' : 'FALLA cierre1'); await b.close(); process.exit(ok ? 0 : 1);
})();
