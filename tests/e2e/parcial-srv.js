// Tras guardar un hito, riesgo, compromiso, decisión o solicitud de cambio, resolverlos o editar una iniciativa se releen solo los registros escritos: en el navegador debe quedar lo mismo que con la relectura completa.
const { chromium, launchOpts } = require('./_pw');
const URL = process.env.APIH_URL || 'http://localhost:8765/demo/index.html';
(async () => {
  const b = await chromium.launch(launchOpts), p = await b.newPage({ viewport: { width: 1440, height: 1000 } }); const errs = []; p.on('pageerror', e => errs.push(e.message));
  await p.addInitScript(() => localStorage.setItem('apih_tour22', '1'));
  await p.goto(URL); await p.waitForTimeout(1500);
  await p.evaluate(() => DataService.pedirListas && DataService.pedirListas());   // esta prueba lee y arma las listas completas a mano
  if (!await p.evaluate(() => !!(DataService.svc && DataService.svc.paginas && DataService.svc.releidos))) { console.log('OK parcial-srv (no aplica: sin relectura parcial)'); await b.close(); return; }
  const pedidas = []; p.on('request', q => { if (/\/api\/v1\/registros\?lista=/.test(q.url())) pedidas.push(q.url()); });
  const ini = await p.evaluate(async () => (await cmdServidor('apih_guardar_iniciativa', { p_tipo: 'Proyecto', p_datos: { titulo: 'Parcial', lider: miUsuario(), area: 'BISE', motivoAlta: 'prueba', inicioPlan: addD(hoy(), -60), finPlan: addD(hoy(), 100) } })).id);
  const foto = () => p.evaluate(() => Object.fromEntries(['ini', 'hitos', 'riesgos', 'decisiones', 'compromisos', 'cambios', 'bitacora'].map(c => [c, St[c].map(o => JSON.stringify(o)).sort()])));
  const r = {};
  const paso = async (nombre, fn, arg) => {
    await p.evaluate(async () => { await DataService.resto; }); await p.waitForTimeout(300);
    const antes = pedidas.length; await p.evaluate(fn, arg); const sinListas = pedidas.length === antes;
    await p.evaluate(async () => { await DataService.resto; }); const parcial = await foto();
    await p.evaluate(async () => { await DataService.refresh(false, true); await DataService.resto; }); const completa = await foto();
    const distintas = Object.keys(completa).filter(c => JSON.stringify(parcial[c]) !== JSON.stringify(completa[c]));
    r[nombre] = sinListas && !distintas.length;
    if (!r[nombre]) console.log(nombre, 'sinListas=' + sinListas, distintas.join(), JSON.stringify(distintas.map(c => [parcial[c].filter(x => !completa[c].includes(x)).slice(0, 2), completa[c].filter(x => !parcial[c].includes(x)).slice(0, 2)])).slice(0, 900));
  };
  await paso('altaHito', ini => cmdServidor('apih_guardar_hito', { p_datos: { ini, nombre: 'Parcial uno', fecha: addD(hoy(), 5) } }), ini);
  const hito = await p.evaluate(() => St.hitos.find(h => h.nombre === 'Parcial uno').id);
  await paso('editaHito', id => cmdServidor('apih_guardar_hito', { p_id: id, p_datos: { nombre: 'Parcial editado' } }), hito);
  await paso('completaHito', id => cmdServidor('apih_hito_estado', { p_id: id, p_completado: true }), hito);
  await paso('altaRiesgo', ini => cmdServidor('apih_guardar_riesgo', { p_datos: { ini, desc: 'Riesgo parcial', cat: 'Proveedor', prob: 4, imp: 4, mit: 'Plan', dueno: miUsuario(), estado: 'Abierto' } }), ini);
  await paso('altaCompromiso', ini => cmdServidor('apih_guardar_compromiso', { p_datos: { ini, texto: 'Compromiso parcial', resp: miUsuario(), de: miUsuario(), limite: addD(hoy(), 3) } }), ini);
  await paso('altaDecision', ini => cmdServidor('apih_guardar_decision', { p_datos: { ini, titulo: 'Decision parcial', tipo: 'Acelerar', solicita: miUsuario(), limite: addD(hoy(), 5) } }), ini);
  await paso('pideCambio', ini => cmdServidor('apih_solicitar_cambio', { p_ini: ini, p_tipo: 'Alcance', p_desc: 'Cambio parcial', p_motivo: 'prueba' }), ini);
  await paso('editaIniciativa', id => cmdServidor('apih_guardar_iniciativa', { p_id: id, p_datos: { titulo: 'Parcial renombrada', finPlan: addD(hoy(), 120) } }), ini);
  await paso('resuelveDecision', () => resolverEnServidor(St.decisiones.find(d => d.titulo === 'Decision parcial'), { estado: 'Aprobada', resolucion: 'ok', aplicar: true }));
  await paso('resuelveCambio', () => cmdServidor('apih_resolver_cambio', { p_id: St.cambios.find(c => c.desc === 'Cambio parcial').id, p_estado: 'Aprobado', p_nota: 'ok' }));
  // cambiar el área cambia quién ve lo suyo: ahí sí se relee todo
  const antes = pedidas.length;
  await p.evaluate(async id => { await cmdServidor('apih_guardar_iniciativa', { p_id: id, p_datos: { area: 'TI' } }); await DataService.resto; }, ini);
  r.cambiaAreaReleeTodo = pedidas.length > antes && await p.evaluate(id => byId(id).area === 'TI', ini);
  const ok = !errs.length && Object.values(r).every(v => v === true);
  console.log(ok ? 'OK parcial-srv' : 'FALLA parcial-srv ' + Object.keys(r).filter(k => r[k] !== true).join(',') + ' ' + errs.join('|')); await b.close(); process.exit(ok ? 0 : 1);
})().catch(e => { console.log('FALLA parcial-srv ' + e.message.replace(/\n/g, ' | ').slice(0, 600)); process.exit(1); });
