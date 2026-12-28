// El sondeo relee solo lo que otra persona cambió: en el navegador queda lo mismo que releyendo todo, sin volver a pedir las listas.
const { chromium, launchOpts } = require('./_pw');
const URL = process.env.APIH_URL || 'http://localhost:8765/demo/index.html';
(async () => {
  const b = await chromium.launch(launchOpts), p = await b.newPage({ viewport: { width: 1440, height: 1000 } }); const errs = []; p.on('pageerror', e => errs.push(e.message));
  await p.addInitScript(() => localStorage.setItem('apih_tour22', '1'));
  await p.goto(URL); await p.waitForTimeout(1500);
  await p.waitForFunction(() => !!(DataService.svc && DataService.snap && !CALC.previo), null, { timeout: 30000 });
  if (!await p.evaluate(() => !!DataService.svc.cambiosDesde)) { console.log('OK sondeo-cambios (no aplica: sin lectura de cambios)'); await b.close(); return; }
  await p.evaluate(() => DataService.pedirListas());
  const ini = await p.evaluate(async () => (await cmdServidor('apih_guardar_iniciativa', { p_tipo: 'Proyecto', p_datos: { titulo: 'Sondeo', lider: miUsuario(), area: 'BISE', motivoAlta: 'prueba', inicioPlan: addD(hoy(), -60), finPlan: addD(hoy(), 100) } })).id);
  let listas = 0; p.on('request', q => { if (/\/api\/v1\/registros\?lista=/.test(q.url())) listas++; });
  const foto = () => p.evaluate(() => Object.fromEntries(['ini', 'hitos', 'riesgos', 'decisiones', 'compromisos', 'cambios', 'bitacora'].map(c => [c, St[c].map(o => JSON.stringify(o)).sort()])));
  const reposo = () => p.evaluate(async () => { await DataService.resto; });
  const r = {};
  const paso = async (nombre, fn, arg) => {
    await p.evaluate(async () => { await DataService.refresh(false, true); await DataService.resto; }); await p.waitForTimeout(500);
    await p.evaluate(fn, arg);   // escribe «otra persona»: por fuera de la pantalla
    const n = listas; await p.evaluate(() => DataService.refresh(true)); await reposo(); const sinListas = listas === n, parcial = await foto();
    await p.evaluate(async () => { await DataService.refresh(false, true); }); await reposo(); const completa = await foto();
    const distintas = Object.keys(completa).filter(c => JSON.stringify(parcial[c]) !== JSON.stringify(completa[c]));
    r[nombre] = sinListas && !distintas.length;
    if (!r[nombre]) errs.push(nombre + ' sinListas=' + sinListas + ' ' + distintas.join() + ' ' + JSON.stringify(distintas.map(c => [parcial[c].filter(x => !completa[c].includes(x)).slice(0, 1), completa[c].filter(x => !parcial[c].includes(x)).slice(0, 1)])).slice(0, 400));
  };
  await paso('alta', ini => DataService.svc.rpc('apih_guardar_hito', { p_datos: { ini, nombre: 'Ajeno', fecha: addD(hoy(), 5) } }), ini);
  await paso('edicion', () => DataService.svc.rpc('apih_guardar_hito', { p_id: St.hitos.find(h => h.nombre === 'Ajeno').id, p_datos: { nombre: 'Ajeno editado' } }));
  await paso('iniciativa', ini => DataService.svc.rpc('apih_guardar_iniciativa', { p_id: ini, p_datos: { titulo: 'Sondeo renombrado' } }), ini);
  // sin cambios no se relee aunque pasen más de 10 minutos; con una escritura hecha fuera de la API (segunda parte de la marca) o al cambiar el día, todo
  const vigencia = await p.evaluate(async () => {
    const lee = async () => { let n = 0; const orig = DataService.loadRemote; DataService.loadRemote = function (...a) { n++; return orig.apply(this, a); }; await DataService.refresh(true); await DataService.resto; DataService.loadRemote = orig; return n; };
    await DataService.refresh(false, true); await DataService.resto; await new Promise(f => setTimeout(f, 500));
    DataService.fullAt = Math.max(new Date().setHours(0, 0, 0, 0), Date.now() - 3600000); const quieto = await lee();
    const stamp = DataService.svc.stamp; DataService.svc.stamp = async () => (await stamp.call(DataService.svc)).split('|')[0] + '|7';
    const externo = await lee(); DataService.svc.stamp = stamp;
    await DataService.refresh(false, true); await DataService.resto; DataService.fullAt = Date.now() - 86400000; const otroDia = await lee();
    return { quieto, externo, otroDia };
  });
  if (vigencia.quieto !== 0 || vigencia.externo !== 1 || vigencia.otroDia !== 1) errs.push('vigencia ' + JSON.stringify(vigencia));
  const ok = !errs.length && Object.keys(r).length === 3 && Object.values(r).every(v => v === true);
  console.log(ok ? 'OK sondeo-cambios' : 'FALLA sondeo-cambios ' + errs.join('|')); await b.close(); process.exit(ok ? 0 : 1);
})().catch(e => { console.log('FALLA sondeo-cambios ' + e.message.replace(/\n/g, ' | ').slice(0, 600)); process.exit(1); });
