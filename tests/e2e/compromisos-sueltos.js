// Sin las listas, compromisos y solicitudes de cambio se crean, editan y marcan sin traerlas.
const { chromium, launchOpts } = require('./_pw');
const URL = process.env.APIH_URL || 'http://localhost:8765/demo/index.html';
const PESADA = /lista=(?:eq\.)?APIH_(Hitos|Riesgos|Decisiones|Compromisos|Cambios)\b/i;
(async () => {
  const b = await chromium.launch(launchOpts), p = await b.newPage({ viewport: { width: 1440, height: 1000 } }); const errs = []; p.on('pageerror', e => errs.push(e.message));
  await p.addInitScript(() => localStorage.setItem('apih_tour22', '1'));
  const pedidas = []; p.on('request', q => { const u = decodeURIComponent(q.url()); if (PESADA.test(u)) pedidas.push(u); });
  await p.goto(URL); await p.waitForTimeout(1500);
  if (!await p.evaluate(() => !!(DataService.svc && DataService.svc.paginas))) { console.log('OK compromisos-sueltos (no aplica: sin lectura por página)'); await b.close(); return; }
  await p.evaluate(async () => {
    await cmdServidor('apih_guardar_iniciativa', { p_tipo: 'Proyecto', p_datos: { titulo: 'Compromisos sueltos', lider: miUsuario(), area: 'BISE', motivoAlta: 'prueba', inicioPlan: addD(hoy(), -60), finPlan: addD(hoy(), 90) } });
    const ini = St.ini.find(i => i.titulo === 'Compromisos sueltos').id, g = (c, a) => DataService.svc.rpc(c, a);
    await g('apih_guardar_compromiso', { p_datos: { ini, texto: 'Acuerdo previo', resp: miUsuario(), de: miUsuario(), limite: addD(hoy(), 5) } });
    await g('apih_solicitar_cambio', { p_ini: ini, p_tipo: 'Alcance', p_desc: 'Cambio previo', p_motivo: 'prueba', p_impacto: '', p_fnue: null, p_pnue: 0 });
  });
  const reposo = async () => { await p.waitForTimeout(600); await p.evaluate(async () => { await DataService.resto; }); await p.waitForFunction(() => !/Cargando|Calculando/.test(document.getElementById('main').innerText), null, { timeout: 15000 }); await p.waitForTimeout(400); };
  const ir = async v => { await p.evaluate(v => go(v), v); await reposo(); };
  const abre = async sel => { await p.click(sel); await p.waitForSelector('#mform', { timeout: 10000 }); await p.waitForTimeout(400); };   // el formulario pone el cursor en su primer campo poco después de abrir
  const guarda = async () => { await p.click('#modal [data-act="msave"]'); await p.waitForSelector('#modal', { state: 'detached', timeout: 15000 }); await reposo(); };
  const dice = async t => (await p.textContent('#main')).includes(t);
  const sinNada = () => p.evaluate(() => DataService.sinListas);
 await p.reload(); await p.waitForTimeout(2500); pedidas.length = 0;
  const r = {};
  await ir('compromisos'); await p.click('#main [data-act="acuv"][data-k="todos"]'); await reposo();
  const fila = t => `#main tr:has-text("${t}")`;
  await abre(fila('Acuerdo previo') + ' [data-act="acuedit"]'); r.abreCompromiso = await p.inputValue('#f_texto') === 'Acuerdo previo';
  await p.fill('#f_texto', 'Acuerdo editado'); await guarda(); r.editaCompromiso = await dice('Acuerdo editado');
 await p.reload(); await p.waitForTimeout(2500); await ir('compromisos'); await p.click('#main [data-act="acuv"][data-k="todos"]'); await reposo();
  await p.click(fila('Acuerdo editado') + ' input[data-chg="acutoggle"]'); await reposo();
  r.cumple = await p.evaluate(async () => (await DataService.svc.rpc('apih_lista_compromisos', { p_filtros: { vista: 'todos', estado: '' }, p_cursor: null, p_limite: 100 })).filas.some(a => a.texto === 'Acuerdo editado' && a.estado === 'Cumplido'));
  await abre('#main [data-act="acunew"]'); await p.fill('#f_texto', 'Acuerdo nuevo'); await p.fill('#f_resp', 'Otra persona'); await guarda(); r.creaCompromiso = await dice('Acuerdo nuevo') || await p.evaluate(async () => (await DataService.svc.rpc('apih_lista_compromisos', { p_filtros: { vista: 'todos', estado: '' }, p_cursor: null, p_limite: 100 })).filas.some(a => a.texto === 'Acuerdo nuevo'));
 await p.reload(); await p.waitForTimeout(2500); await ir('cambios');
  await p.click('#main [data-act="chge"][data-k=""]'); await reposo();
  // quien puede resolver no ve «Editar» en la fila: se dispara la misma acción
  await p.evaluate(async () => { const c = (await DataService.svc.rpc('apih_lista_cambios', { p_filtros: {}, p_cursor: null, p_limite: 100 })).filas.find(c => c.desc === 'Cambio previo'), b = document.createElement('button'); b.dataset.act = 'chgedit'; b.dataset.id = c.id; b.id = 'probar'; document.getElementById('main').appendChild(b); });
  await abre('#probar'); r.abreCambio = await p.inputValue('#f_desc') === 'Cambio previo'; await p.click('#modal [data-act="mclose"]');
 await p.reload(); await p.waitForTimeout(2500); await ir('cambios');
  await abre(fila('Cambio previo') + ' [data-act="chgdec"][data-e="Rechazado"]'); await p.fill('#f_nota', 'No procede'); await guarda();
  r.resuelveCambio = await p.evaluate(async () => (await DataService.svc.rpc('apih_lista_cambios', { p_filtros: { estado: '' }, p_cursor: null, p_limite: 100 })).filas.some(c => c.desc === 'Cambio previo' && c.estado === 'Rechazado'));
  r.sinListas = !pedidas.length && await sinNada();
  if (pedidas.length) errs.push('pidió ' + pedidas[0]);
  const ok = !errs.length && Object.values(r).every(v => v === true);
  console.log(ok ? 'OK compromisos-sueltos' : 'FALLA compromisos-sueltos ' + Object.keys(r).filter(k => r[k] !== true).join(',') + ' ' + errs.join('|')); await b.close(); process.exit(ok ? 0 : 1);
})().catch(e => { console.log('FALLA compromisos-sueltos ' + e.message.replace(/\n/g, ' | ').slice(0, 600)); process.exit(1); });
