// Con filtro por persona, las vistas que el servidor resuelve se ven igual sin las listas que con ellas.
const { chromium, launchOpts } = require('./_pw');
const URL = process.env.APIH_URL || 'http://localhost:8765/demo/index.html';
const PESADA = /lista=(?:eq\.)?APIH_(Hitos|Riesgos|Decisiones|Compromisos|Cambios)\b/i;
(async () => {
  const b = await chromium.launch(launchOpts), p = await b.newPage({ viewport: { width: 1440, height: 1000 } });
  await p.addInitScript(() => localStorage.setItem('apih_tour22', '1'));
  const errs = []; p.on('pageerror', e => errs.push(e.message));
  const pedidas = []; p.on('request', q => { const u = decodeURIComponent(q.url()); if (PESADA.test(u)) pedidas.push(u); });
  await p.goto(URL); await p.waitForTimeout(1500);
  if (!await p.evaluate(() => !!(DataService.svc && DataService.svc.paginas))) { console.log('OK persona-sin-listas (no aplica: sin lectura por página)'); await b.close(); return; }
  await p.evaluate(async () => {
    const yo = miUsuario(), Q = 'Quena Persona', g = (c, a) => DataService.svc.rpc(c, a);
    const alta = async (titulo, lider) => { await cmdServidor('apih_guardar_iniciativa', { p_tipo: 'Proyecto', p_datos: { titulo, lider, area: 'BISE', motivoAlta: 'prueba', inicioPlan: addD(hoy(), -60), finPlan: addD(hoy(), 60), presupuesto: 1000000 } }); return St.ini.find(i => i.titulo === titulo).id; };
    const a = await alta('Lidera Quena', Q), b = await alta('Hito de Quena', yo), c = await alta('Riesgo de Quena', yo), d = await alta('Sin Quena', yo);
    for (const [ini, hr, rd] of [[a, yo, yo], [b, Q, yo], [c, yo, Q], [d, yo, yo]]) {
      await g('apih_guardar_hito', { p_datos: { ini, nombre: 'Hito ' + ini, fecha: addD(hoy(), -2), resp: hr } });
      await g('apih_guardar_riesgo', { p_datos: { ini, desc: 'Riesgo ' + ini, prob: 3, imp: 3, dueno: rd } });
      await g('apih_guardar_decision', { p_datos: { ini, titulo: 'Decision ' + ini, tipo: 'Acelerar', solicita: yo, limite: addD(hoy(), -1) } });
      await g('apih_guardar_compromiso', { p_datos: { ini, texto: 'Comp ' + ini, resp: hr, de: yo, limite: addD(hoy(), -1) } });
      await g('apih_comentar', { p_ini: ini, p_texto: 'Nota ' + ini });
      await g('apih_solicitar_cambio', { p_ini: ini, p_tipo: 'Alcance', p_desc: 'Cambio ' + ini, p_motivo: 'prueba' });
    }
  });
  const reposo = async () => { await p.waitForTimeout(900); await p.evaluate(async () => { await DataService.resto; }); await p.waitForFunction(() => !/Cargando|Calculando/.test(document.getElementById('main').innerText), null, { timeout: 30000 }).catch(() => { }); await p.waitForTimeout(300); };
  const recargar = async () => { await p.reload(); await p.waitForFunction(() => window.DataService && DataService.svc && DataService.svc.paginas && document.querySelector('[data-chg="respG"]'), null, { timeout: 30000 }); await p.waitForTimeout(300); };
  const vistas = ['dashboard', 'portfolio', 'roadmap', 'gantt', 'bitacora', 'calendario', 'hitos', 'riesgos', 'compromisos', 'cambios', 'analisis', 'capacidad', 'hojaruta'];
  // la pantalla y los contadores del menú (con persona y sin las listas, el servidor los cuenta acotados a sus iniciativas)
  const texto = () => p.evaluate(() => document.getElementById('main').innerText.replace(/\s+/g, ' ') + ' || MENÚ ' + [...document.querySelectorAll('[data-act="go"]')].filter(e => !document.getElementById('main').contains(e)).map(e => e.innerText.replace(/\s+/g, ' ')).join(' | '));
  const liviana = {}, r = {};
  // el filtro se elige en el selector «Responsable» (vive dentro de un desplegable: se dispara su cambio)
  const elegir = async () => { await p.evaluate(() => { const s = document.querySelector('[data-chg="respG"]'); s.value = 'Quena Persona'; s.dispatchEvent(new Event('change', { bubbles: true })); }); await reposo(); };
  for (const v of vistas) {
    await recargar(); pedidas.length = 0;
    await p.evaluate(v => go(v), v); await reposo(); await elegir();
    liviana[v] = await texto(); r[v] = !pedidas.length && await p.evaluate(() => DataService.sinListas);
    if (pedidas.length) errs.push(v + ' pidió ' + pedidas[0]);
  }
  for (const v of vistas) {
    await recargar(); await p.evaluate(() => DataService.pedirListas());
    await p.evaluate(v => go(v), v); await reposo(); await elegir();
    const c = await texto(), l = liviana[v];
    if (l !== c) { let j = 0; while (l[j] === c[j]) j++; r[v] = false; errs.push(v + ' LIVIANA «' + l.slice(j - 40, j + 80) + '» COMPLETA «' + c.slice(j - 40, j + 80) + '»'); }
  }
  // el hito que responde Quena está; el de la iniciativa sin ella, no
  const [suyo, ajeno] = await p.evaluate(() => ['Hito de Quena', 'Sin Quena'].map(t => 'Hito ' + St.ini.find(i => i.titulo === t).id));
  r.filtrado = liviana.hitos.includes(suyo) && !liviana.hitos.includes(ajeno);
  // si lo de la persona no cabe en una página (aquí, forzada a 2 filas), queda «Cargar más» y no se cargan las listas
  const sinPie = t => t.replace(/ ?3 de 3/, '').trim();
  for (const v of ['portfolio', 'roadmap', 'gantt']) {
    await recargar(); pedidas.length = 0;
    await p.evaluate(() => { const rpc = DataService.svc.rpc.bind(DataService.svc); DataService.svc.rpc = (c, a) => rpc(c, /^apih_lista_(portafolio|roadmap|cronograma)$/.test(c) ? { ...a, p_limite: 2 } : a); });
    await p.evaluate(v => go(v), v); await reposo(); await elegir();
    const antes = await texto(), mas = p.locator('#main [data-act="pagmas"]');
    r['mas_' + v] = antes.includes('2 de 3') && await mas.count() === 1;
    if (r['mas_' + v]) { await mas.click(); await reposo(); r['todo_' + v] = sinPie(await texto()) === sinPie(liviana[v]) && !pedidas.length && await p.evaluate(() => DataService.sinListas); }
  }
  const ok = !errs.length && Object.values(r).every(v => v === true);
  console.log(ok ? 'OK persona-sin-listas' : 'FALLA persona-sin-listas ' + Object.keys(r).filter(k => r[k] !== true).join(',') + ' ' + errs.join('|')); await b.close(); process.exit(ok ? 0 : 1);
})().catch(e => { console.log('FALLA persona-sin-listas ' + e.message.replace(/\n/g, ' | ').slice(0, 600)); process.exit(1); });
