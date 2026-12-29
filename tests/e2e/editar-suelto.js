// Sin las listas, crear, editar, completar, resolver y comentar desde el panel se hacen sin traerlas, con el mismo formulario y resultado.
const { chromium, launchOpts } = require('./_pw');
const URL = process.env.APIH_URL || 'http://localhost:8765/demo/index.html';
const PESADA = /lista=(?:eq\.)?APIH_(Hitos|Riesgos|Decisiones|Compromisos|Cambios)\b/i;
(async () => {
  const b = await chromium.launch(launchOpts), p = await b.newPage({ viewport: { width: 1440, height: 1000 } }); const errs = []; p.on('pageerror', e => errs.push(e.message));
  await p.addInitScript(() => localStorage.setItem('apih_tour22', '1'));
  const pedidas = []; p.on('request', q => { const u = decodeURIComponent(q.url()); if (PESADA.test(u)) pedidas.push(u); });
  await p.goto(URL); await p.waitForTimeout(1500);
  if (!await p.evaluate(() => !!(DataService.svc && DataService.svc.paginas))) { console.log('OK editar-suelto (no aplica: sin lectura por página)'); await b.close(); return; }
  const ini = await p.evaluate(async () => {
    await cmdServidor('apih_guardar_iniciativa', { p_tipo: 'Proyecto', p_datos: { titulo: 'Editar suelto', lider: miUsuario(), area: 'BISE', motivoAlta: 'prueba', inicioPlan: addD(hoy(), -60), finPlan: addD(hoy(), 90) } });
    const ini = St.ini.find(i => i.titulo === 'Editar suelto').id, g = (c, a) => DataService.svc.rpc(c, a);
    await g('apih_guardar_hito', { p_datos: { ini, nombre: 'Hito previo', fecha: addD(hoy(), 9), resp: miUsuario() } });
    await g('apih_guardar_riesgo', { p_datos: { ini, desc: 'Riesgo previo', cat: 'Proveedor', prob: 4, imp: 4, mit: 'Plan', dueno: miUsuario(), estado: 'Abierto' } });
    await g('apih_guardar_decision', { p_datos: { ini, titulo: 'Decision previa', tipo: 'Acelerar', solicita: miUsuario(), limite: addD(hoy(), 8) } });
    return ini;
  });
  const reposo = async () => { await p.waitForTimeout(500); await p.evaluate(async () => { await DataService.resto; }); await p.waitForFunction(() => !/Cargando/.test(document.body.innerText), null, { timeout: 15000 }); await p.waitForTimeout(500); };
  const ficha = async () => { await p.evaluate(id => { if (UI.panel) Acts.panelx({}); Acts.ficha({ id }); }, ini); await reposo(); await p.evaluate(() => Acts.flall({ m: 'open' })); await p.waitForTimeout(300); };
  const valores = () => p.evaluate(() => [...document.querySelectorAll('#mform input, #mform select, #mform textarea')].map(x => x.id + '=' + (x.type === 'checkbox' ? x.checked : x.value)).join(' '));
  const abre = async sel => { await p.click(sel); await p.waitForSelector('#mform', { timeout: 10000 }); await p.waitForTimeout(400); };   // el formulario pone el cursor en su primer campo poco después de abrir
  const guarda = async () => { await p.click('#modal [data-act="msave"]'); await p.waitForSelector('#modal', { state: 'detached', timeout: 15000 }); await reposo(); };
  const dice = async t => (await p.evaluate(() => document.body.innerText)).includes(t);
    await p.reload(); await p.waitForTimeout(2500); pedidas.length = 0;
  const r = {};
  const forms = {};
  for (const [t, coll, texto] of [['hito', 'hitos', 'Hito previo'], ['risk', 'riesgos', 'Riesgo previo'], ['dec', 'decisiones', 'Decision previa']]) {
    const id = await p.evaluate(async ([x, t]) => (await DataService.svc.buscar(x)).find(y => y.t === t).id, [texto, t]); forms[t] = { id };
  }
  // completar un hito desde la casilla del panel
  await ficha(); await p.click('input[data-chg="hitotoggle"]:visible'); await reposo();
  r.completa = await p.evaluate(id => St.hitos.some(h => h.id === id && h.completado), forms.hito.id) && await p.isChecked('input[data-chg="hitotoggle"]:visible');
  // alta y edición
  await abre('[data-act="new"][data-t="hito"]:visible'); await p.fill('#f_nombre', 'Hito nuevo suelto'); await guarda(); r.altaHito = await dice('Hito nuevo suelto');
  await ficha(); await abre('[data-act="new"][data-t="risk"]:visible'); await p.fill('#f_desc', 'Riesgo nuevo suelto'); await p.fill('#f_mit', 'Plan'); await guarda(); r.altaRiesgo = await dice('Riesgo nuevo suelto');
  await p.evaluate(id => selectEntity('risk', id), forms.risk.id); await reposo(); await abre('#panel [data-act="edit"]'); await p.fill('#f_desc', 'Riesgo editado suelto'); await guarda(); r.editaRiesgo = await dice('Riesgo editado suelto');
  await p.evaluate(id => selectEntity('dec', id), forms.dec.id); await reposo(); await abre('#panel [data-act="resolvedec"]'); await p.fill('#f_resolucion', 'Conforme'); await guarda(); r.resuelve = await dice('Aprobada');
  await ficha(); await p.fill('#cmt', 'Comentario suelto'); await p.click('[data-act="comment"]:visible'); await reposo(); await ficha(); r.comenta = await dice('Comentario suelto');
  r.sinListas = !pedidas.length && await p.evaluate(() => DataService.sinListas);
  if (pedidas.length) errs.push('pidió ' + pedidas[0]);
  // los formularios de edición traen los mismos valores sin las listas y con ellas
  const leer = async completas => {
    await p.reload(); await p.waitForTimeout(2500); if (completas) await p.evaluate(() => DataService.pedirListas());
    const out = [];
    for (const [t, f] of Object.entries(forms)) { await p.evaluate(([t, id]) => selectEntity(t, id), [t, f.id]); await reposo(); await abre('#panel [data-act="edit"]'); out.push(await valores()); await p.click('#modal [data-act="mclose"]'); }
    return out;
  };
  const sin = await leer(false), con = await leer(true), distintos = sin.map((v, k) => v === con[k] ? '' : v + ' / ' + con[k]).filter(Boolean);
  r.mismoFormulario = !distintos.length;
  const ok = !errs.length && Object.values(r).every(v => v === true);
  console.log(ok ? 'OK editar-suelto' : 'FALLA editar-suelto ' + Object.keys(r).filter(k => r[k] !== true).join(',') + ' ' + distintos.join(' || ') + ' ' + errs.join('|')); await b.close(); process.exit(ok ? 0 : 1);
})().catch(e => { console.log('FALLA editar-suelto ' + e.message.replace(/\n/g, ' | ').slice(0, 600)); process.exit(1); });
