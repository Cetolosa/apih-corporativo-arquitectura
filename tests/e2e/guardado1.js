// Guardado sin pérdidas ni duplicados: solo viaja lo cambiado, Enter repetido no duplica, una respuesta perdida no se reintenta sola y reenviar no crea otro registro.
const { chromium, launchOpts, URL_BACKEND } = require('./_pw');
const URL = process.env.APIH_URL || 'http://localhost:8765/demo/index.html';
(async () => {
  const b = await chromium.launch(launchOpts), p = await b.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message));
  if (!URL_BACKEND) { console.log('OK guardado1 (requiere servidor)'); await b.close(); return; }
  await p.addInitScript(() => localStorage.setItem('apih_tour22', '1'));
  await p.goto(URL); await p.waitForTimeout(2500);
  const releer = () => p.evaluate(() => DataService.refresh(true, true));
  const riesgos = async t => { await releer(); return p.evaluate(x => St.riesgos.filter(y => y.desc === x).length, t); };
  const r = {};
  // el guardado puede tardar más con la máquina cargada: se espera a que el formulario se cierre, no un tiempo fijo
  const cerrado = async () => { await p.waitForSelector('#mform', { state: 'detached', timeout: 20000 }).catch(() => { }); await p.evaluate(async () => { await DataService.resto; }); };
  // 1) otra persona cambia un campo mientras el formulario está abierto: se conserva
  await p.evaluate(() => cmdServidor('apih_guardar_iniciativa', { p_id: null, p_tipo: 'Proyecto', p_datos: { titulo: 'Base guardado', lider: 'Christian Tolosa (prueba)', motivoAlta: 'prueba', area: 'BISE' } }));
  await p.waitForFunction(() => St.ini.length);
  await p.evaluate(() => { riskForm(null, St.ini[0].id); document.querySelector('#f_desc').value = 'BASE'; Acts.msave(); });
  await p.waitForFunction(() => !document.querySelector('#mform') && St.riesgos.some(x => x.desc === 'BASE'));
  const id = await p.evaluate(() => { const x = St.riesgos.find(y => y.desc === 'BASE'); Acts.edit({ t: 'risk', id: x.id }); return x.id; });
  await p.evaluate(i => DataService.svc.rpc('apih_guardar_riesgo', { p_id: i, p_datos: { mit: 'MITIGACION-AJENA' } }), id);   // por fuera del formulario abierto
  await p.waitForTimeout(400);   // el formulario pone el cursor en su primer campo poco después de abrir: escribir antes cae en otro campo
  await p.fill('#f_desc', 'DESCRIPCION-PROPIA'); await p.click('[data-act="msave"]'); await cerrado();
  await releer(); const x = await p.evaluate(i => St.riesgos.find(y => y.id === i), id); r.ambos = x.desc === 'DESCRIPCION-PROPIA' && x.mit === 'MITIGACION-AJENA';
  // 2) Enter repetido: un solo registro
  const nuevo = t => p.evaluate(txt => { riskForm(null, St.ini[0].id); document.querySelector('#f_desc').value = txt; }, t);
  await nuevo('DOBLE-ENTER'); await p.evaluate(() => { Acts.msave(); Acts.msave(); Acts.msave(); }); await p.waitForTimeout(2500);
  r.unaVez = await riesgos('DOBLE-ENTER') === 1;
  // 3) el servidor guarda pero la respuesta se pierde: sin reintento automático, y volver a guardar no duplica
  let envios = 0;
  await p.route('**/apih_guardar_riesgo', async route => { envios++; await route.fetch(); if (envios === 1) return route.abort(); return route.continue(); });
  await nuevo('RESPUESTA-PERDIDA'); await p.click('[data-act="msave"]'); await p.waitForTimeout(3500);
  r.sinReintento = envios === 1; r.abierto = !!(await p.$('#mform'));
  await p.unroute('**/apih_guardar_riesgo');
  await p.click('[data-act="msave"]'); await cerrado();
  r.sinDuplicar = await riesgos('RESPUESTA-PERDIDA') === 1; r.cerrado = !(await p.$('#mform'));
  const ok = !errs.length && Object.values(r).every(Boolean);
  console.log(JSON.stringify(r), errs.join(' | ')); console.log(ok ? 'OK guardado1' : 'FALLA guardado1'); await b.close(); process.exit(ok ? 0 : 1);
})();
