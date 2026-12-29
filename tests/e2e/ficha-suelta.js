// Sin las listas, el panel y la ficha piden solo lo de su iniciativa y se ven igual que con las listas completas.
const { chromium, launchOpts } = require('./_pw');
const URL = process.env.APIH_URL || 'http://localhost:8765/demo/index.html';
const PESADA = /lista=(?:eq\.)?APIH_(Hitos|Riesgos|Decisiones|Compromisos|Cambios)\b/i;
(async () => {
  const b = await chromium.launch(launchOpts), p = await b.newPage({ viewport: { width: 1440, height: 1000 } }); const errs = []; p.on('pageerror', e => errs.push(e.message));
  await p.addInitScript(() => localStorage.setItem('apih_tour22', '1'));
  const pedidas = []; p.on('request', q => { const u = decodeURIComponent(q.url()); if (PESADA.test(u)) pedidas.push(u); });
  await p.goto(URL); await p.waitForTimeout(1500);
  if (!await p.evaluate(() => !!(DataService.svc && DataService.svc.paginas))) { console.log('OK ficha-suelta (no aplica: sin lectura por página)'); await b.close(); return; }
  const ids = await p.evaluate(async () => {
    const ids = [];
    for (let k = 0; k < 2; k++) {
      await cmdServidor('apih_guardar_iniciativa', { p_tipo: 'Proyecto', p_datos: { titulo: 'Suelta ' + k, lider: miUsuario(), area: 'BISE', motivoAlta: 'prueba', inicioPlan: addD(hoy(), -60), finPlan: addD(hoy(), 60) } });
      ids.push(St.ini.find(i => i.titulo === 'Suelta ' + k).id);
    }
    const g = (c, a) => DataService.svc.rpc(c, a);
    for (const ini of ids) {
      for (const n of [-10, 4, 30]) await g('apih_guardar_hito', { p_datos: { ini, nombre: 'Hito ' + ini + ' ' + n, fecha: addD(hoy(), n), resp: miUsuario() } });
      await g('apih_guardar_riesgo', { p_datos: { ini, desc: 'Riesgo ' + ini, cat: 'Proveedor', prob: 5, imp: 5, mit: 'Plan', dueno: miUsuario(), estado: 'Abierto' } });
      await g('apih_guardar_decision', { p_datos: { ini, titulo: 'Decision ' + ini, tipo: 'Acelerar', solicita: miUsuario(), limite: addD(hoy(), -5) } });
      await g('apih_guardar_compromiso', { p_datos: { ini, texto: 'Compromiso ' + ini, resp: miUsuario(), de: miUsuario(), limite: addD(hoy(), -3) } });
      await g('apih_solicitar_cambio', { p_ini: ini, p_tipo: 'Alcance', p_desc: 'Cambio ' + ini, p_motivo: 'prueba' });
      await g('apih_comentar', { p_ini: ini, p_tema: null, p_texto: 'Comentario ' + ini });
    }
    return ids;
  });
  const listo = async () => { await p.waitForFunction(() => !/Cargando/.test(document.getElementById('panel').textContent + (document.getElementById('main').querySelector('#esperaListas') ? 'Cargando' : '')), null, { timeout: 15000 }); await p.waitForTimeout(700); };
  const texto = () => p.evaluate(() => ['main', 'panel'].map(k => k === 'panel' && document.getElementById('app').classList.contains('nopanel') ? '' : document.getElementById(k).innerText.replace(/\s+/g, ' ')).join(' | '));
  const casos = [['resumen'], ['hitos'], ['riesgos'], ['actividad'], ['alertas'], ['hito'], ['risk'], ['dec'], ['ficha']];
  const ver = async ([c]) => {
    await p.evaluate(([c, id]) => {
      if (c === 'ficha') return Acts.ficha({ id });
      UI.view = 'dashboard';
      if (['hito', 'risk', 'dec'].includes(c)) { const x = window.__sueltos[c]; selectEntity(c, x); } else selectEntity('ini', id, c);
    }, [c, ids[1]]);
    await p.waitForTimeout(500); await listo(); return texto();
  };
  const cargar = async () => { await p.reload(); await p.waitForTimeout(2500); await p.evaluate(s => { window.__sueltos = s; }, sueltos); };
  await p.reload(); await p.waitForTimeout(2000); await p.evaluate(() => DataService.pedirListas());
  const sueltos = await p.evaluate(id => ({ hito: St.hitos.find(x => x.ini === id).id, risk: St.riesgos.find(x => x.ini === id).id, dec: St.decisiones.find(x => x.ini === id).id }), ids[1]);
  const r = {}, difieren = [];
  for (const c of casos) {
    await cargar(); await p.evaluate(() => DataService.pedirListas()); await p.evaluate(() => render()); const con = await ver(c);
    await cargar(); pedidas.length = 0; const sin = await ver(c);
    if (con !== sin) { let k = 0; while (con[k] === sin[k]) k++; difieren.push(c[0] + ': con «' + con.slice(k - 60, k + 80) + '» sin «' + sin.slice(k - 60, k + 80) + '»'); }
    if (pedidas.length) difieren.push(c[0] + ' pidió listas');
    if (!con.includes(ids[1])) difieren.push(c[0] + ' no muestra la iniciativa');
  }
  r.iguales = !difieren.length;
  // las señales del panel llegan del servidor (solo las de su iniciativa) y se muestran
  await cargar(); const panel = await ver(['resumen']);
  r.senales = /Atención|En orden/i.test(panel) && await p.evaluate(id => (CALC.senales[id] || []).length > 0 && Object.keys(CALC.senales).length === 1, ids[1]);
  // releer no deja el panel en blanco ni trae las listas
  await cargar(); await ver(['hitos']); pedidas.length = 0;
  await p.evaluate(async () => { await DataService.refresh(false, true); await DataService.resto; }); await p.waitForTimeout(800); await listo();
  r.releeSinListas = !pedidas.length && (await texto()).includes('Hito ' + ids[1]);
  const ok = !errs.length && Object.values(r).every(v => v === true);
  console.log(ok ? 'OK ficha-suelta' : 'FALLA ficha-suelta ' + Object.keys(r).filter(k => r[k] !== true).join(',') + ' ' + difieren.slice(0, 4).join(' || ') + ' ' + errs.join('|')); await b.close(); process.exit(ok ? 0 : 1);
})().catch(e => { console.log('FALLA ficha-suelta ' + e.message.replace(/\n/g, ' | ').slice(0, 600)); process.exit(1); });
