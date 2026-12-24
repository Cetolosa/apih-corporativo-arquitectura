// Arranque: una sola consulta (más la bitácora, después); con «Recordar en este dispositivo» se pinta al instante la última vista, en solo lectura, y se borra al cerrar sesión
const { chromium, launchOpts } = require('./_pw');
const URL = process.env.APIH_URL || 'http://localhost:8765/demo/index.html';
(async () => {
  const b = await chromium.launch(launchOpts), errs = [], r = {};
  const nueva = async recordar => {
    const c = await b.newContext({ viewport: { width: 1440, height: 1000 } });
    await c.addInitScript(rec => { localStorage.setItem('apih_tour22', '1'); const j = rec && sessionStorage.getItem('APIH_SB'); if (j) { localStorage.setItem('APIH_SB', j); sessionStorage.removeItem('APIH_SB'); } }, recordar);
    const p = await c.newPage(); p.on('pageerror', e => errs.push(e.message)); p.pide = [];
    p.on('request', q => { const m = q.url().match(/\/rest\/v1\/(?:rpc\/)?(\w+)/); if (m) p.pide.push(m[1] + (/lista=eq/.test(q.url()) ? ':lista' : '')); });
    return p;
  };
  const sembrar = async p => { await p.waitForTimeout(2000); await p.evaluate(async () => { St.ini.push({ id: 'PRJ-901', legacy: '', tipo: 'Proyecto', titulo: 'Vista previa', desc: 'x', area: 'BISE', lider: miUsuario(), estado: 'En curso', fase: 'Ejecución', rag: 'Verde', prioridad: 'Media', deps: [] }); await sembrarSt(); }); };
  const listo = p => p.waitForFunction(() => window.CALC && !CALC.pend && !CALC.pendCalc && !CALC.previo && St.ini.length > 0, null, { timeout: 20000 });
  let soltar; const retener = async p => { const libre = new Promise(ok => soltar = ok); await p.route('**/rpc/apih_arranque', async ruta => { await libre; await ruta.continue(); }); p.pide.length = 0; await p.reload(); await p.waitForTimeout(2500); };
  const estado = p => p.evaluate(() => ({ previo: !!CALC.previo, clase: document.querySelector('#app').classList.contains('previo'), ro: document.querySelector('#app').classList.contains('ro'), n: St.ini.length }));

  let p = await nueva(false); await p.goto(URL); await p.waitForFunction(() => window.DataService && DataService.svc, null, { timeout: 20000 });
  if (await p.evaluate(() => typeof DataService.svc.arranque !== 'function')) { console.log('OK omitida: este transporte no agrupa el arranque ni guarda la última vista'); await b.close(); return; }
  await sembrar(p); p.pide.length = 0; await p.reload(); await listo(p); await p.waitForTimeout(800);
  r.unaConsulta = p.pide.filter(x => x === 'apih_arranque').length === 1 && p.pide.filter(x => x === 'registros_v:lista').length <= 1 && !p.pide.includes('apih_contexto');   // la única lista aparte es la bitácora
  const n = await p.evaluate(() => St.ini.length);
  await retener(p); let e = await estado(p); r.sinRecordarNoGuarda = !e.previo && e.n === 0; soltar(); await listo(p);

  p = await nueva(true); await p.goto(URL); await listo(p); await p.waitForTimeout(800);
  await retener(p); e = await estado(p);
  r.alInstante = e.previo && e.clase && e.ro && e.n === n;
  r.sinEscribir = !p.pide.includes('apih_mantener') && await p.evaluate(async () => (await cmdServidor('apih_eliminar', { p_lista: 'x', p_id: 'y' })) === null) && !p.pide.includes('apih_eliminar');
  if (process.env.CAPTURA) await p.screenshot({ path: process.env.CAPTURA + '_previa.png' });
  soltar(); await listo(p); e = await estado(p); r.luegoActual = !e.clase && !e.ro && e.n === n;

  await p.waitForTimeout(1500); const orden = p.pide.filter(x => /apih_(trabajo|mantener)/.test(x)); r.mantenerAlFinal = orden[0] === 'apih_trabajo';
  await p.unroute('**/rpc/apih_arranque'); await p.waitForTimeout(800);
  await p.evaluate(() => DataService.olvidar()); await retener(p); e = await estado(p); r.cerrarBorra = !e.previo && e.n === 0; soltar(); await listo(p);

  await p.unroute('**/rpc/apih_arranque'); await p.route('**/rpc/apih_arranque', ruta => ruta.fulfill({ status: 404, contentType: 'application/json', body: '{"message":"no existe"}' }));
  await p.evaluate(() => DataService.olvidar()); p.pide.length = 0; await p.reload(); await listo(p);
  r.sinFuncionSigue = p.pide.includes('registros_v:lista') && await p.evaluate(() => St.ini.length) === n;

  await p.unroute('**/rpc/apih_arranque'); await p.reload(); await listo(p); await p.waitForTimeout(800);

  // una publicación nueva descarta la vista guardada
  await retener(p); soltar(); await listo(p); await p.waitForTimeout(800);
  await p.context().route('**/apih-config.js*', ruta => ruta.fulfill({ status: 200, contentType: 'text/javascript', body: "window.APIH_BUILD = { v: 'X9.9' };" }));
  await retener(p); e = await estado(p); r.versionNuevaDescarta = !e.previo && e.n === 0; soltar(); await listo(p);
  await p.unroute('**/rpc/apih_arranque');

  // una relectura lenta que empezó antes no pisa a la posterior
  r.lentaNoPisa = await p.evaluate(async () => {
    const svc = DataService.svc, real = svc.getProjects.bind(svc); let soltar1, n = 0; const freno = new Promise(ok => soltar1 = ok);
    svc.getProjects = async () => { const x = await real(); if (!n++) { await freno; return x.map(o => Object.assign({}, o, { titulo: 'VIEJO' })); } return x; };
    const a = DataService.refresh(false, true); await new Promise(ok => setTimeout(ok, 800));
    const b = DataService.refresh(false, true); await b; soltar1(); await a; svc.getProjects = real;
    return St.ini.some(o => o.id === 'PRJ-901' && o.titulo === 'Vista previa');
  });
  // tras guardar, la pantalla se actualiza antes de que lleguen cielo y trabajo, y la acción termina con todo al día
  let abrir; const freno = new Promise(ok => abrir = ok); await p.route('**/rpc/apih_cielo', async ruta => { await freno; await ruta.continue(); });
  await p.evaluate(() => { window.fin = false; delete CALC.ini['PRJ-901']; DataService.refresh(false, true).then(() => window.fin = true); });
  await p.waitForFunction(() => CALC.viejo && !!CALC.ini['PRJ-901'], null, { timeout: 15000 }); r.releeAntes = await p.evaluate(() => !window.fin);
  abrir(); await p.waitForFunction(() => window.fin && !CALC.viejo, null, { timeout: 15000 }); r.releeCompleto = true; await p.unroute('**/rpc/apih_cielo');

  // si el cálculo falla, se reintenta solo
  let fallos = 2; await p.route('**/rpc/apih_calculos', ruta => fallos-- > 0 ? ruta.fulfill({ status: 500, contentType: 'application/json', body: '{"message":"corte"}' }) : ruta.continue());
  await p.evaluate(() => DataService.olvidar()); await p.reload(); await listo(p); r.reintenta = fallos < 0 || fallos === 0;

  r.errores = errs.slice(0, 3); await b.close();
  console.log(JSON.stringify(r));
  if (Object.entries(r).some(([k, v]) => k === 'errores' ? v.length : !v)) { console.log('FALLA vista-previa'); process.exit(1); }
})();
