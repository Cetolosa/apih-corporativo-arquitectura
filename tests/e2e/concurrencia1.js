// H07: dos sesiones en el navegador. La segunda recibe conflicto y no sobrescribe (registro y ajuste compartido); los guardados propios no chocan.
const { chromium, launchOpts } = require('./_pw');
const URL = process.env.APIH_URL || 'http://localhost:8765/demo/index.html';
(async () => {
  const b = await chromium.launch(launchOpts), errs = [];
  const abrirSesion = async () => {
    const p = await b.newPage({ viewport: { width: 1440, height: 1000 } }); p.on('pageerror', e => errs.push(e.message));
    await p.addInitScript(() => localStorage.setItem('apih_tour22', '1'));
    await p.goto(URL); await p.waitForFunction(() => !!(window.DataService && DataService.svc && DataService.snap && !CALC.previo), null, { timeout: 30000 });
    return p;
  };
  const a = await abrirSesion();
  if (!await a.evaluate(() => DataService.svc.controlaCambios)) { console.log('OK concurrencia1 (no aplica: sin servidor)'); await b.close(); return; }
  const id = await a.evaluate(async () => {
    await cmdServidor('apih_guardar_iniciativa', { p_tipo: 'Proyecto', p_datos: { titulo: 'Dos sesiones', lider: miUsuario(), area: 'BISE', motivoAlta: 'prueba' } });
    const ini = St.ini.find(i => i.titulo === 'Dos sesiones').id;
    return (await DataService.svc.rpc('apih_guardar_riesgo', { p_datos: { ini, desc: 'Riesgo compartido', cat: 'Otro', prob: 2, imp: 2, mit: 'Plan', dueno: miUsuario(), estado: 'Abierto' } })).id;
  });
  const q = await abrirSesion(), r = {};
  const valor = p => p.evaluate(async i => JSON.parse((await DataService.svc.porCodigo(['APIH_Riesgos'], [i])).filas.length ? JSON.stringify((await DataService.svc.porCodigo(['APIH_Riesgos'], [i])).filas[0].registro) : 'null'), id);
  // registro: la segunda sesión envía cómo lo veía
  const antes = await valor(q);
  await a.evaluate(([i, x]) => DataService.svc.rpc('apih_guardar_riesgo', { p_id: i, p_datos: { desc: 'Cambiado por A' }, p_antes: x }), [id, { desc: antes.desc }]);
  r.conflictoRegistro = await q.evaluate(async ([i, x]) => await cmdServidor('apih_guardar_riesgo', { p_id: i, p_datos: { desc: 'Cambiado por B' }, p_antes: x }) === null, [id, { desc: antes.desc }]);
  r.quedaA = (await valor(a)).desc === 'Cambiado por A';
  r.avisa = await q.evaluate(() => /otra persona cambió/.test(document.body.innerText));
  // ajuste compartido (calendario): B guarda sobre una copia atrasada
  const guardar = (p, t) => p.evaluate(async t => { St.eventos = [...(St.eventos || []), { id: 'E-' + t, f: hoy(), t }]; save(); await new Promise(ok => setTimeout(ok, 600)); while (DataService.busy || DataService.dirty) await new Promise(ok => setTimeout(ok, 100)); }, t);
  const eventos = () => a.evaluate(async () => { const s = await DataService.svc.getSettings(); return (s.eventos || []).map(e => e.t).join(); });
  await a.evaluate(() => DataService.refresh(false, true)); await q.evaluate(() => DataService.refresh(false, true));
  await guardar(a, 'A1'); await guardar(a, 'A2'); r.propiosSeguidos = await eventos() === 'A1,A2';
  await guardar(q, 'B1'); await q.waitForTimeout(800); r.conflictoAjuste = await eventos() === 'A1,A2';
  r.veLoVigente = await q.evaluate(() => (St.eventos || []).map(e => e.t).join() === 'A1,A2');
  await guardar(q, 'B2'); r.reintenta = await eventos() === 'A1,A2,B2';
  // preferencia personal: un comando propio la reescribe y el guardado siguiente de la pantalla no choca
  await q.evaluate(async () => { await cmdServidor('apih_guardar_tarea', { p_tarea: { t: 'pendiente', cat: 'Trabajo' } }); });
  r.preferencia = await q.evaluate(async () => { cfgSet(miUsuario(), { ui: 'pro' }); save(); await new Promise(ok => setTimeout(ok, 600)); while (DataService.busy || DataService.dirty) await new Promise(ok => setTimeout(ok, 100));
    const u = (await DataService.svc.getSettings()).cfgU; return Object.values(u).some(v => v.ui === 'pro' && v.sem && v.sem.t.length === 1); });
  r.errores = errs; console.log(JSON.stringify(r));
  const ok = !errs.length && Object.entries(r).every(([k, v]) => k === 'errores' || v === true);
  console.log(ok ? 'OK concurrencia1' : 'FALLA concurrencia1'); await b.close(); process.exit(ok ? 0 : 1);
})();
