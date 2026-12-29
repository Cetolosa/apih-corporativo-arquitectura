// Sin las listas, editar una iniciativa, ver su informe, reporte y etapas piden solo lo suyo y muestran lo mismo que con todo cargado.
const { chromium, launchOpts } = require('./_pw');
const URL = process.env.APIH_URL || 'http://localhost:8765/demo/index.html';
const PESADA = /lista=(?:eq\.)?APIH_(Hitos|Riesgos|Decisiones|Compromisos|Cambios)\b/i;
(async () => {
  const b = await chromium.launch(launchOpts), p = await b.newPage({ viewport: { width: 1440, height: 1000 } }); const errs = []; p.on('pageerror', e => errs.push(e.message));
  await p.addInitScript(() => localStorage.setItem('apih_tour22', '1'));
  const pedidas = []; p.on('request', q => { const u = decodeURIComponent(q.url()); if (PESADA.test(u)) pedidas.push(u); });
  await p.goto(URL); await p.waitForTimeout(1500);
  if (!await p.evaluate(() => !!(DataService.svc && DataService.svc.paginas))) { console.log('OK acciones-iniciativa (no aplica: sin lectura por página)'); await b.close(); return; }
  const ini = await p.evaluate(async () => {
    await cmdServidor('apih_guardar_iniciativa', { p_tipo: 'Proyecto', p_datos: { titulo: 'Acciones de iniciativa', lider: miUsuario(), area: 'BISE', motivoAlta: 'prueba', inicioPlan: addD(hoy(), -60), finPlan: addD(hoy(), 90) } });
    const ini = St.ini.find(i => i.titulo === 'Acciones de iniciativa').id, g = (c, a) => DataService.svc.rpc(c, a);
    await g('apih_guardar_hito', { p_datos: { ini, nombre: 'Hito de la accion', fecha: addD(hoy(), 9), resp: miUsuario() } });
    await g('apih_guardar_riesgo', { p_datos: { ini, desc: 'Riesgo de la accion', cat: 'Proveedor', prob: 4, imp: 4, mit: 'Plan', dueno: miUsuario(), estado: 'Abierto' } });
    await g('apih_guardar_decision', { p_datos: { ini, titulo: 'Decision de la accion', tipo: 'Acelerar', solicita: miUsuario(), limite: addD(hoy(), 8) } });
    await g('apih_guardar_compromiso', { p_datos: { ini, texto: 'Acuerdo de la accion', resp: miUsuario(), de: miUsuario(), limite: addD(hoy(), 5) } });
    await g('apih_solicitar_cambio', { p_ini: ini, p_tipo: 'Alcance', p_desc: 'Cambio de la accion', p_motivo: 'prueba', p_impacto: '', p_fnue: null, p_pnue: 0 });
    return ini;
  });
  const cerrar = () => p.evaluate(() => Modal.close());
  const leer = async completas => {
    await p.reload(); await p.waitForTimeout(2500); if (completas) await p.evaluate(() => DataService.pedirListas());
    const out = {};
    for (const [k, act, d] of [['editar', 'edit', { t: 'ini' }], ['informe', 'informe', {}], ['reporte', 'reporte', {}], ['etapa', 'etapa', {}]]) {
      // cada acción parte sin lo de la iniciativa en memoria
      await p.reload(); await p.waitForTimeout(1800); if (completas) await p.evaluate(() => DataService.pedirListas());
      await p.evaluate(([act, d]) => { const b = document.createElement('button'); b.dataset.act = act; Object.assign(b.dataset, d); b.id = 'probar'; document.getElementById('main').appendChild(b); b.click(); }, [act, Object.assign({ id: ini }, d)]);
      await p.waitForSelector('#modal', { timeout: 15000 }); await p.waitForTimeout(1200);
      out[k] = await p.evaluate(() => { const m = document.getElementById('modal'), f = m.querySelector('iframe'); return (m.textContent + ' ' + [...m.querySelectorAll('input, select, textarea')].map(x => x.id + '=' + x.value).join(' ') + ' ' + (f ? (f.srcdoc || f.contentDocument.body.textContent) : '')).replace(/\s+/g, ' '); });
      await cerrar();
    }
    return out;
  };
  pedidas.length = 0;
  const sin = await leer(false), traidas = pedidas.slice();
  const con = await leer(true);
  const r = { sinListas: !traidas.length, iguales: Object.keys(sin).every(k => sin[k] === con[k]), conDatos: sin.editar.includes('Riesgo de la accion') && sin.informe.includes('Hito de la accion') };
  if (traidas.length) errs.push('pidió ' + traidas[0]);
  Object.keys(sin).filter(k => sin[k] !== con[k]).forEach(k => { let n = 0; while (sin[k][n] === con[k][n]) n++; errs.push(k + ': «' + sin[k].slice(n - 300, n + 200) + '» / «' + con[k].slice(n - 300, n + 200) + '»'); });
  const ok = !errs.length && Object.values(r).every(v => v === true);
  console.log(ok ? 'OK acciones-iniciativa' : 'FALLA acciones-iniciativa ' + Object.keys(r).filter(k => r[k] !== true).join(',') + ' ' + errs.join('|')); await b.close(); process.exit(ok ? 0 : 1);
})().catch(e => { console.log('FALLA acciones-iniciativa ' + e.message.replace(/\n/g, ' | ').slice(0, 1500)); process.exit(1); });
