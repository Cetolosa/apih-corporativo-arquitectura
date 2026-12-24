// El cambio se ve antes de que el servidor responda; si el servidor lo rechaza, se deshace y el formulario vuelve con lo escrito.
const { chromium, launchOpts, URL_BACKEND } = require('./_pw');
const URL = process.env.APIH_URL || 'http://localhost:8765/demo/index.html';
(async () => {
  const b = await chromium.launch(launchOpts), p = await b.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message));
  if (!URL_BACKEND) { console.log('OK instante1 (requiere servidor)'); await b.close(); return; }
  await p.addInitScript(() => localStorage.setItem('apih_tour22', '1'));
  await p.goto(URL); await p.waitForTimeout(2500);
  await p.evaluate(() => cmdServidor('apih_guardar_iniciativa', { p_id: null, p_tipo: 'Proyecto', p_datos: { titulo: 'Instante', lider: 'Christian Tolosa (prueba)', motivoAlta: 'prueba', area: 'BISE' } }));
  await p.evaluate(() => { riskForm(null, St.ini[0].id); document.querySelector('#f_desc').value = 'ORIGINAL'; Acts.msave(); });
  await p.waitForFunction(() => !document.querySelector('#mform') && St.riesgos.some(x => x.desc === 'ORIGINAL'));
  await p.waitForTimeout(1500);
  const editar = t => p.evaluate(x => { Acts.edit({ t: 'risk', id: St.riesgos[0].id }); document.querySelector('#f_desc').value = x; Acts.msave(); }, t);
  const estado = () => p.evaluate(() => ({ desc: St.riesgos[0].desc, visible: !!document.querySelector('#modal') && document.querySelector('#modal').style.display !== 'none', campo: (document.querySelector('#f_desc') || {}).value }));
  let soltar, aceptar = true;
  await p.route('**/apih_guardar_riesgo', async route => { await new Promise(ok => soltar = ok); return aceptar ? route.continue() : route.fulfill({ status: 400, contentType: 'application/json', body: '{"message":"APIH: rechazado en la prueba","code":"22023"}' }); });
  const r = {};
  await editar('ACEPTADO'); await p.waitForTimeout(400);
  let e = await estado(); r.antesDeResponder = e.desc === 'ACEPTADO' && !e.visible;
  soltar(); await p.waitForTimeout(2000); e = await estado(); r.queda = e.desc === 'ACEPTADO' && e.campo === undefined;
  aceptar = false; await editar('RECHAZADO'); await p.waitForTimeout(400);
  r.anticipa = (await estado()).desc === 'RECHAZADO';
  soltar(); await p.waitForTimeout(1500); e = await estado(); r.deshace = e.desc === 'ACEPTADO' && e.visible && e.campo === 'RECHAZADO';
  const ok = !errs.length && Object.values(r).every(Boolean);
  console.log(JSON.stringify(r), errs.join(' | ')); console.log(ok ? 'OK instante1' : 'FALLA instante1'); await b.close(); process.exit(ok ? 0 : 1);
})();
