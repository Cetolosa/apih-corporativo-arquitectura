// Con lectura por página las listas pesadas llegan después: mientras tanto cada vista se ve igual que completa o muestra «Cargando…», y no se actúa sobre listas vacías.
const { chromium, launchOpts } = require('./_pw');
const URL = process.env.APIH_URL || 'http://localhost:8765/demo/index.html';
const PESADAS = /comandos\/|apih_Hitos|APIH_Hitos|APIH_Riesgos|APIH_Decisiones|APIH_Compromisos|APIH_Cambios/;
(async () => {
  const b = await chromium.launch(launchOpts), p = await b.newPage({ viewport: { width: 1440, height: 1000 } }); const errs = []; p.on('pageerror', e => errs.push(e.message));
  await p.addInitScript(() => localStorage.setItem('apih_tour22', '1'));
  await p.goto(URL); await p.waitForTimeout(1500);
  if (!await p.evaluate(() => !!(DataService.svc && DataService.svc.paginas))) { console.log('OK espera-srv (no aplica: sin lectura por página)'); await b.close(); return; }
  await p.evaluate(async () => {
    const ids = [];
    for (let k = 0; k < 3; k++) ids.push((await cmdServidor('apih_guardar_iniciativa', { p_tipo: 'Proyecto', p_datos: { titulo: 'Espera ' + k, lider: miUsuario(), area: 'BISE', motivoAlta: 'prueba', inicioPlan: addD(hoy(), -60), finPlan: addD(hoy(), 100) } })).id);
    const g = (c, a) => DataService.svc.rpc(c, a);
    for (const ini of ids) {
      await g('apih_guardar_hito', { p_datos: { ini, nombre: 'Hito vencido ' + ini, fecha: addD(hoy(), -10), resp: miUsuario() } });
      await g('apih_guardar_hito', { p_datos: { ini, nombre: 'Hito pronto ' + ini, fecha: addD(hoy(), 4), resp: miUsuario() } });
      await g('apih_guardar_riesgo', { p_datos: { ini, desc: 'Riesgo ' + ini, cat: 'Proveedor', prob: 5, imp: 5, mit: 'Plan', dueno: miUsuario(), estado: 'Abierto' } });
      await g('apih_guardar_decision', { p_datos: { ini, titulo: 'Decision ' + ini, tipo: 'Acelerar', solicita: miUsuario(), limite: addD(hoy(), -5) } });
      await g('apih_guardar_compromiso', { p_datos: { ini, texto: 'Compromiso ' + ini, resp: miUsuario(), de: miUsuario(), limite: addD(hoy(), -3) } });
      await g('apih_solicitar_cambio', { p_ini: ini, p_tipo: 'Alcance', p_desc: 'Cambio ' + ini, p_motivo: 'prueba' });
    }
    await DataService.refresh(false, true);
  });
  // segunda carga, sin última vista guardada y con las listas pesadas retenidas
  await p.evaluate(() => DataService.olvidar());
  let soltar; const retenido = new Promise(r => soltar = r);
  await p.route(u => /apih_Hitos|APIH_Hitos|APIH_Riesgos|APIH_Decisiones|APIH_Compromisos|APIH_Cambios/i.test(decodeURIComponent(u.href)), async r => { await retenido; await r.continue(); });
  await p.reload(); await p.waitForFunction(() => typeof DataService !== 'undefined' && DataService.sinListas === true && document.querySelector('#main').textContent.length > 20, null, { timeout: 20000 });
  await p.waitForTimeout(1500);
  const r = {};
  const foto = async v => { await p.evaluate(([v, tab]) => { UI.view = v; UI.sel = null; UI.fichaId = 'PRJ-001'; UI.dtab = tab || 'hitos'; render(); }, v.split(':')); await p.waitForTimeout(900); await p.evaluate(() => render()); await p.waitForTimeout(300);
    return p.evaluate(() => { const m = document.getElementById('main'); return { espera: !!m.querySelector('#esperaListas'), t: m.innerText.replace(/\s+/g, ' ').replace(/Mi trabajo \d+/g, 'Mi trabajo') }; }); };
  const vistas = (await p.evaluate(() => Object.keys(Views))).concat('dashboard:dec', 'dashboard:work'), antes = {};
  for (const v of vistas) antes[v] = await foto(v);
  await p.evaluate(() => { UI.view = 'dashboard'; render(); });
  const modal = await p.evaluate(() => !!document.getElementById('modal'));
  await p.evaluate(() => { const b = document.createElement('button'); b.dataset.act = 'new'; b.dataset.t = 'com'; b.id = 'probar'; document.getElementById('main').appendChild(b); b.click(); });
  r.bloquea = !modal && await p.evaluate(() => !document.getElementById('modal'));
  r.campana = await p.evaluate(() => document.getElementById('bellN').textContent !== '');   // avisos y alertas no necesitan las listas
  r.busqueda = await p.evaluate(async () => { const i = document.getElementById('gs'); i.value = 'Hito'; i.dispatchEvent(new Event('input', { bubbles: true })); await new Promise(x => setTimeout(x, 800)); const g = document.getElementById('gsres'); const no = !g || !g.classList.contains('open'); i.value = ''; return no; });
  soltar();
  await p.waitForFunction(() => DataService.sinListas === false && St.hitos.length >= 6, null, { timeout: 20000 });
  await p.waitForTimeout(1500);
  const distintas = [];
  for (const v of vistas) { const d = await foto(v); if (d.espera) distintas.push(v + ' (sigue esperando)'); else if (!antes[v].espera && !/Cargando/.test(antes[v].t) && antes[v].t !== d.t) distintas.push(v); }
  r.iguales = !distintas.length; r.algunaDirecta = vistas.filter(v => !antes[v].espera).length >= 8;
  if (distintas.length) errs.push('difieren: ' + distintas.join(', '));
  console.log('directas: ' + vistas.filter(v => !antes[v].espera).join(' '));
  const ok = !errs.length && Object.values(r).every(v => v === true);
  console.log(ok ? 'OK espera-srv' : 'FALLA espera-srv ' + Object.keys(r).filter(k => r[k] !== true).join(',') + ' ' + errs.join('|')); await b.close(); process.exit(ok ? 0 : 1);
})().catch(e => { console.log('FALLA espera-srv ' + e.message.replace(/\n/g, ' | ').slice(0, 600)); process.exit(1); });
