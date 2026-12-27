// Con lectura por página, los formularios buscan la iniciativa en el servidor en vez de desplegar la cartera completa.
const { chromium, launchOpts } = require('./_pw');
const URL = process.env.APIH_URL || 'http://localhost:8765/demo/index.html';
(async () => {
  const b = await chromium.launch(launchOpts), p = await b.newPage({ viewport: { width: 1440, height: 1000 } }); const errs = []; p.on('pageerror', e => errs.push(e.message));
  await p.addInitScript(() => localStorage.setItem('apih_tour22', '1'));
  await p.goto(URL); await p.waitForTimeout(1500);
  if (!await p.evaluate(() => !!(DataService.svc && DataService.svc.paginas))) { console.log('OK buscador-form (no aplica: sin lectura por página)'); await b.close(); return; }
  const [a, z] = await p.evaluate(async () => {
    const alta = async titulo => (await cmdServidor('apih_guardar_iniciativa', { p_tipo: 'Proyecto', p_datos: { titulo, lider: miUsuario(), area: 'BISE', motivoAlta: 'prueba', inicioPlan: addD(hoy(), -30), finPlan: addD(hoy(), 90) } })).id;
    const a = await alta('Zafiro central'), z = await alta('Topacio detenido');
    await cmdServidor('apih_transicion', { p_id: z, p_fase: null, p_estado: 'Stand By', p_motivo: 'prueba' });
    await DataService.refresh(false, true); await DataService.resto; return [a, z];
  });
  const enStandBy = await p.evaluate(z => byId(z).estado === 'Stand By', z);
  const r = { standBy: enStandBy }, abrir = act => p.evaluate(act => { Modal.close(); Acts[act.a](act.d); }, act);
  const opciones = () => p.$$eval('#dl_ini option', o => o.map(x => x.value));
  const escribir = async t => { await p.fill('#q_ini', t); await p.waitForTimeout(500); };
  const guardar = async () => { await p.click('[data-act="msave"]'); await p.waitForTimeout(900); return p.evaluate(() => !!document.getElementById('modal')); };
  await abrir({ a: 'new', d: { t: 'hito' } }); await p.waitForSelector('#q_ini');
  r.sinDesplegable = await p.evaluate(() => !document.querySelector('#modal select[name="ini"]'));
  await p.fill('#f_nombre', 'Hito buscado');
  r.exige = await guardar();
  await escribir('Zafir'); r.sugiere = (await opciones()).includes(a + ' · Zafiro central');
  r.noGuardaSinElegir = await guardar();
  await escribir(a + ' · Zafiro central'); r.elige = await p.$eval('#f_ini', e => e.value) === a;
  const abierto = await guardar(); await p.evaluate(async () => { await DataService.resto; });
  r.guarda = !abierto && await p.evaluate(a => St.hitos.some(h => h.nombre === 'Hito buscado' && h.ini === a), a);
  await abrir({ a: 'new', d: { t: 'hito' } }); await p.waitForSelector('#q_ini'); await escribir(z.toLowerCase());
  r.codigo = await p.$eval('#f_ini', e => e.value) === z;
  await p.evaluate(() => Modal.close());
  await p.evaluate(() => hitoForm(St.hitos.find(h => h.nombre === 'Hito buscado')));
  r.editaMuestra = await p.$eval('#q_ini', e => e.value) === a + ' · Zafiro central' && await p.$eval('#f_ini', e => e.value) === a;
  for (const [nombre, act] of [['riesgo', { a: 'new', d: { t: 'risk' } }], ['decision', { a: 'new', d: { t: 'dec' } }], ['compromiso', { a: 'acunew', d: {} }], ['cambio', { a: 'chgnew', d: {} }]]) {
    await abrir(act); r[nombre] = !!await p.waitForSelector('#q_ini', { timeout: 3000 }).catch(() => null);
    if (r[nombre]) { await escribir('Topac'); r[nombre] = (await opciones()).includes(z + ' · Topacio detenido'); }
  }
  const ok = !errs.length && Object.values(r).every(v => v === true);
  console.log(ok ? 'OK buscador-form' : 'FALLA buscador-form ' + Object.keys(r).filter(k => r[k] !== true).join(',') + ' ' + errs.join('|')); await b.close(); process.exit(ok ? 0 : 1);
})().catch(e => { console.log('FALLA buscador-form ' + e.message.replace(/\n/g, ' | ').slice(0, 600)); process.exit(1); });
