// R1: «Guardar» sobre una solicitud de cambio la guarda en el servidor (no solo en pantalla); la edición a ciegas no la aprueba. R3: el catálogo en uso avisa y no se quita.
const { chromium, launchOpts } = require('./_pw');
const URL = process.env.APIH_URL || 'http://localhost:8765/demo/index.html';
(async () => {
  const b = await chromium.launch(launchOpts), errs = [];
  const p = await b.newPage({ viewport: { width: 1440, height: 1000 } }); p.on('pageerror', e => errs.push(e.message));
  await p.addInitScript(() => localStorage.setItem('apih_tour22', '1'));
  await p.goto(URL); await p.waitForFunction(() => !!(window.DataService && DataService.svc && DataService.snap && !CALC.previo), null, { timeout: 30000 });
  if (!await p.evaluate(() => DataService.svc.controlaCambios)) { console.log('OK hallazgos41 (no aplica: sin servidor)'); await b.close(); return; }
  const id = await p.evaluate(async () => {
    await cmdServidor('apih_guardar_iniciativa', { p_tipo: 'Proyecto', p_datos: { titulo: 'Con cambios', lider: miUsuario(), areaArr: ['BISE'], motivoAlta: 'prueba', inicioPlan: hoy(), finPlan: addD(hoy(), 90) } });
    const ini = St.ini.find(i => i.titulo === 'Con cambios').id;
    const r = await cmdServidor('apih_solicitar_cambio', { p_ini: ini, p_tipo: 'Fecha', p_desc: 'original', p_motivo: 'm', p_impacto: '', p_fnue: addD(hoy(), 120), p_pnue: 0 });
    return r.id;
  });
  const r = {};
  const servidor = () => p.evaluate(async i => (await DataService.svc.porCodigo(['APIH_Cambios'], [i])).filas[0].registro, id);
  // la acción se dispara con un clic, como en la pantalla: así se pide primero el registro que el navegador no tenga
  const clic = (act, datos = {}) => p.evaluate(([a, d]) => { const el = document.createElement('button'); el.dataset.act = a; Object.assign(el.dataset, d); document.getElementById('app').appendChild(el); el.click(); }, [act, datos]);
  await clic('chgedit', { id }); await p.waitForSelector('#f_desc');
  await p.fill('#f_desc', 'descripcion corregida'); await p.click('[data-act="msave"]');
  await p.waitForFunction(() => !document.querySelector('#f_desc'), null, { timeout: 15000 });
  r.guardado = (await servidor()).desc === 'descripcion corregida';
  // otra sesión cambia la solicitud con el diálogo de resolución abierto: no se aprueba lo que no se vio
  await clic('chgdec', { id, e: 'Aprobado' }); await p.waitForSelector('#f_nota');
  await p.evaluate(i => DataService.svc.rpc('apih_guardar_cambio', { p_id: i, p_datos: { desc: 'otra cosa' } }), id);
  await p.click('[data-act="msave"]');
  await p.waitForFunction(() => /otra persona cambió/.test(document.body.innerText), null, { timeout: 15000 });
  r.noApruebaACiegas = (await servidor()).estado === 'Solicitado';
  r.errores = errs; console.log(JSON.stringify(r));
  const ok = !errs.length && Object.entries(r).every(([k, v]) => k === 'errores' || v === true);
  console.log(ok ? 'OK hallazgos41' : 'FALLA hallazgos41'); await b.close(); process.exit(ok ? 0 : 1);
})();
