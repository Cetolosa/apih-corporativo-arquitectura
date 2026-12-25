// Lo que no hace falta para la primera pantalla llega después (generador de láminas, bitácora) y los hitos se muestran por tramos
const { chromium, launchOpts } = require('./_pw');
const URL = process.env.APIH_URL || 'http://localhost:8765/demo/index.html';
(async () => {
  const b = await chromium.launch(launchOpts), errs = [], r = {};
  const c = await b.newContext({ viewport: { width: 1440, height: 1000 } });
  await c.addInitScript(() => localStorage.setItem('apih_tour22', '1'));
  const p = await c.newPage(); p.on('pageerror', e => errs.push(e.message));
  const listo = q => q.waitForFunction(() => window.CALC && !CALC.pend && !CALC.pendCalc, null, { timeout: 30000 });
  await p.goto(URL); await p.waitForFunction(() => window.DataService && DataService.svc, null, { timeout: 20000 }); await listo(p);
  await p.evaluate(async () => {
    St.ini.push(Object.assign({}, ESQUEMA.projects.tpl(), { id: 'PRJ-950', titulo: 'Diferidos', area: 'BISE', tipo: 'Proyecto', fase: 'Ejecución', estado: 'En curso', lider: miUsuario() }));
    for (let k = 0; k < 130; k++) St.hitos.push({ id: 'HIT-9' + (100 + k), ini: 'PRJ-950', nombre: 'Hito ' + k, fase: 'Ejecución', fecha: addD(hoy(), k), completado: false, fechaReal: null, resp: miUsuario() });
    await sembrarSt(); await cmdServidor('apih_comentar', { p_ini: 'PRJ-950', p_tema: null, p_texto: 'nota para la bitácora' });
  });
  // hitos por tramos
  r.tramo = await p.evaluate(() => { if (DataService.svc.paginas) return true;   // con lectura por página, los tramos los prueba paginas.js
    UI.view = 'hitos'; render(); const n = () => document.querySelectorAll('#main tbody tr[data-t="hito"]').length, a = n(); Acts.hmore(); return a === 100 && n() === 130; });
  // sin el puente de pruebas, el generador se pide aparte y la pantalla de presentaciones espera a que llegue
  const q = await c.newPage(); q.on('pageerror', e => errs.push(e.message));
  let soltar; const freno = new Promise(ok => soltar = ok);
  await q.route('**/puente-pruebas.js', x => x.fulfill({ status: 200, contentType: 'text/javascript', body: '' }));
  await q.route('**/js/08g-generador-ensamble.js', async x => { await freno; await x.continue(); });
  await q.goto(URL + '#/presentaciones'); await q.waitForSelector('text=Cargando presentaciones', { timeout: 20000 }); r.espera = true;
  soltar(); await q.waitForSelector('.thumbs .th', { timeout: 20000 }); r.llega = true;
  // la bitácora no viene en la consulta de arranque, pero llega
  const t = await c.newPage(); t.on('pageerror', e => errs.push(e.message));
  if (await p.evaluate(() => typeof DataService.svc.arranque === 'function')) {
    let listas = null; t.on('request', x => { if (/rpc\/apih_arranque/.test(x.url()) && !listas) listas = x.postData(); });
    await t.goto(URL); await t.waitForFunction(() => window.DataService && DataService.svc, null, { timeout: 20000 }); 
    const llego = await t.waitForFunction(() => window.St && (St.bitacora || []).some(x => /nota para la bit/.test(JSON.stringify(x))), null, { timeout: 30000 }).then(() => true, () => false);   // llega después de la primera pantalla
    r.bitacoraAparte = !/Bitacora/.test(listas || 'Bitacora') && llego;
  }
  r.errores = errs.slice(0, 3); await b.close();
  console.log(JSON.stringify(r));
  if (Object.entries(r).some(([k, v]) => k === 'errores' ? v.length : !v)) { console.log('FALLA diferidos'); process.exit(1); }
})().catch(e => { console.error(String(e).slice(0, 600)); process.exit(1); });
