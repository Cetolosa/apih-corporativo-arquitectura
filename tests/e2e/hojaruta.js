// Hoja de ruta: marcar desde la ficha, instrucciones, pegar resultado, editar sin perder al regenerar, lámina y PowerPoint
const { chromium, launchOpts } = require('./_pw');
const URL = process.env.APIH_URL || 'http://localhost:8765/demo/index.html';
(async () => {
  const b = await chromium.launch(launchOpts); const p = await b.newPage({ viewport: { width: 1440, height: 1000 }, acceptDownloads: true });
  await p.addInitScript(() => localStorage.setItem('apih_tour22', '1')); const errs = []; p.on('pageerror', e => errs.push(e.message));
  await p.goto(URL); await p.waitForTimeout(2000);
  const r = {};
  const ids = ['PRJ-901', 'PRJ-902'];
  await p.evaluate(async () => {
    UI.uiOv = 'pro'; const me = miUsuario(), H = hoy(), mk = (id, t) => ({ id, legacy: '', tipo: 'Proyecto', titulo: t, desc: t, area: 'BISE', lider: me, estado: 'En curso', fase: 'Ejecución', rag: 'Verde', prioridad: 'Media', moneda: 'CLP', avance: 40, creada: addD(H, -400), faseDesde: addD(H, -100), origen: 'importación', est: [], hist: [[addD(H, -50), 40]], tags: [], deps: [], rec: null, folio: '', oc: '', ahorroReal: 0, inicioReal: addD(H, -300), inicioPlan: addD(H, -300), finPlan: addD(H, 100), propuestaOrigen: null, estadoMotivo: '', estadoRev: null, gastado: 0, proyecto: null, actualizada: addD(H, -1), ultimoInforme: addD(H, -1), michelin: [], logros: '', proximos: '', issue: '' });
    St.ini.push(mk('PRJ-901', 'Food Trace'), Object.assign(mk('PRJ-902', 'Middleware'), { ultimoInforme: addD(H, -12) })); await sembrarSt(); await DataService.refresh(false, true); render();
  });
  await p.waitForTimeout(600);
  const ini = k => p.evaluate(id => { const i = byId(id); return { prioritaria: i.prioritaria, atencion: i.atencion, ruta: i.ruta }; }, ids[k]);
  await p.evaluate(id => Acts.ficha({ id }), ids[0]); await p.waitForTimeout(700);
  await p.check('#main .hr-barra [data-chg="hrpri"]'); await p.waitForFunction(id => byId(id).prioritaria === true, ids[0]);
  await p.selectOption('#main .hr-barra [data-chg="hrat"]', 'Urgencia actual'); await p.waitForFunction(id => byId(id).atencion === 'Urgencia actual', ids[0]);
  r.marcaFicha = true; if (process.env.CAPTURA) await p.screenshot({ path: process.env.CAPTURA + '_ficha.png' });
  await p.evaluate(() => Acts.go({ v: 'hojaruta' })); await p.waitForTimeout(600);
  if (await p.$('#main select.hr-add')) await p.selectOption('#main .hr-add', ids[1]);
  else {   // con lecturas del servidor se agrega escribiendo
    await p.fill('#main input.hr-add', 'Middle'); await p.waitForFunction(() => document.querySelector('#dl-hradd option'));
    await p.fill('#main input.hr-add', await p.$eval('#dl-hradd option', o => o.value)); await p.press('#main input.hr-add', 'Tab');
  }
  await p.waitForFunction(id => byId(id).prioritaria === true, ids[1]); await p.waitForTimeout(500);
  r.lista = await p.$$eval('#main .hr-item', x => x.length) === 2;
  r.mismoCampo = await p.$eval('#main .hr-cab [data-chg="hrat"]', e => e.value === '');
  await p.selectOption('#main .hr-cab [data-chg="hrat"]', 'En seguimiento prioritario'); await p.waitForFunction(id => byId(id).atencion === 'En seguimiento prioritario', ids[1]);
  r.instr = await p.evaluate(async () => { let t = ''; navigator.clipboard.writeText = x => { t = x; return Promise.resolve(); }; Acts.hrcopiar({}); return /apih-hoja-ruta/.test(t) && !/presupuesto|gastado/.test(t) && !new RegExp('\\bI' + 'A\\b').test(t); });
  const hoy = await p.evaluate(() => hoy().slice(0, 7));
  const pegar = async foco => {
    await p.click('#main [data-act="hrpegar"]'); await p.fill('#hr_res', '```json\n' + JSON.stringify({ formato: 'apih-hoja-ruta', v: 1, iniciativas: ids.map((id, n) => ({ id, nombre: 'Iniciativa ' + n, desc: 'Registra consumos en terreno y actualiza el stock.', foco: foco + n, avance: '3 servicios; 69% (30/11)', hito: 'Ene: versión 2.0 · Feb: piloto', riesgo: 'Autenticación y perfiles', barras: [{ t: 'Pilotos', de: hoy, a: hoy, e: 'actual' }] })) }) + '\n```');
    await p.waitForFunction(() => !document.querySelector('#hr_ok').disabled); await p.click('#hr_ok'); await p.waitForTimeout(1800);
  };
  if (process.env.CAPTURA) await p.screenshot({ path: process.env.CAPTURA + '_pre.png' });
  await pegar('Foco '); r.cargado = (await ini(0)).ruta.fin.foco === 'Foco 0' && (await ini(1)).ruta.fin.foco === 'Foco 1';
  await p.click(`#main .hr-item[data-id="${ids[0]}"]`); await p.waitForTimeout(300);
  await p.fill('#main textarea[data-k="foco"]', 'Mi texto'); await p.waitForTimeout(400); await p.click('#main [data-act="hrguardar"]'); await p.waitForTimeout(1200);
  r.editado = (await ini(0)).ruta.fin.foco === 'Mi texto';
  await pegar('Nuevo '); const x = await ini(0);
  r.noPisa = x.ruta.fin.foco === 'Mi texto' && x.ruta.gen.foco === 'Nuevo 0' && x.ruta.nuevo.includes('foco') && (await ini(1)).ruta.fin.foco === 'Nuevo 1';
  r.aviso = /Texto nuevo/.test(await p.textContent('#main .hr-t'));
  if (process.env.CAPTURA) await p.screenshot({ path: process.env.CAPTURA + '_pantalla.png', fullPage: true });
  await p.click('#main [data-act="hrlamina"]'); await p.waitForTimeout(800);
  r.lamina = /Iniciativas prioritarias/.test(await p.textContent('#modal')) && /Mi texto/.test(await p.textContent('#modal'));
  if (process.env.CAPTURA) await p.screenshot({ path: process.env.CAPTURA + '_lamina.png' });
  const [dl] = await Promise.all([p.waitForEvent('download'), p.click('#modal [data-act="hrpptx"]')]);
  r.pptx = /\.pptx$/.test(dl.suggestedFilename()); if (process.env.CAPTURA) await dl.saveAs(process.env.CAPTURA + '.pptx');
  /* sin actualizar (más de 7 días), fecha al pie de la lámina y orden a mano que se conserva al recargar */
  r.sello = /Información actualizada y descargada \d{2}-\d{2}-\d{4}/.test(await p.textContent('#modal'));
  await p.click('#modal [data-act="mclose"]'); await p.waitForTimeout(400);
  const orden = () => p.$$eval('#main .hr-item', x => x.map(e => e.dataset.id).join());
  r.atraso = await p.$eval(`#main .hr-item[data-id="${ids[1]}"]`, e => /Sin actualizar · 12 d/.test(e.textContent)) && await p.$eval(`#main .hr-item[data-id="${ids[0]}"]`, e => !/Sin actualizar/.test(e.textContent) && /Actualizado hace 1 d/.test(e.textContent));
  r.topes = await p.$eval('#main .hr-fila:first-child [data-s="-1"]', e => e.disabled) && await orden() === ids.join();
  await p.click(`#main [data-act="hrmover"][data-s="-1"][data-id="${ids[1]}"]`); await p.waitForTimeout(2000);
  r.subio = await orden() === [ids[1], ids[0]].join();
  await p.reload(); await p.waitForFunction(() => typeof St !== 'undefined' && St && St.ini.length); await p.waitForTimeout(1500);
  await p.evaluate(() => { UI.uiOv = 'pro'; Acts.go({ v: 'hojaruta' }); }); await p.waitForSelector('#main .hr-item'); await p.waitForTimeout(600);
  r.conserva = await orden() === [ids[1], ids[0]].join();
  if (process.env.CAPTURA) await p.screenshot({ path: process.env.CAPTURA + '_orden.png' });
  await p.click('#main [data-act="hrlamina"]'); await p.waitForTimeout(800);
  const lam = await p.textContent('#modal'); r.laminaOrden = lam.indexOf('Iniciativa 1') < lam.indexOf('Iniciativa 0');
  if (process.env.CAPTURA) await p.screenshot({ path: process.env.CAPTURA + '_lamina2.png' });
  r.errores = errs; console.log(JSON.stringify(r));
  const ok = Object.entries(r).every(([k, v]) => k === 'errores' ? !v.length : v === true);
  console.log(ok ? 'OK hojaruta' : 'FALLA hojaruta'); await b.close(); process.exit(ok ? 0 : 1);
})();
