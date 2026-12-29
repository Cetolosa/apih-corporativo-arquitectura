// La tabla (columnas de hitos), «Tarjetas» y «Mes completo» sin las listas cargadas: se ven igual que con ellas y no las cargan.
const { chromium, launchOpts } = require('./_pw');
const URL = process.env.APIH_URL || 'http://localhost:8765/demo/index.html';
(async () => {
  const b = await chromium.launch(launchOpts); const errs = []; let p;
  const abrir = async () => { p = await b.newPage({ viewport: { width: 1440, height: 1000 } }); p.on('pageerror', e => errs.push(e.message)); await p.addInitScript(() => localStorage.setItem('apih_tour22', '1')); };   // página nueva: sin nada guardado de la anterior
  await abrir();
  const listo = () => p.waitForFunction(() => !!(DataService.svc && DataService.snap && !CALC.previo && !CALC.pend), null, { timeout: 30000 });
  await p.goto(URL); await p.waitForTimeout(1500); await listo();
  if (!await p.evaluate(() => !!DataService.svc.paginas)) { console.log('OK mes-y-tarjetas (no aplica: sin lectura por página)'); await b.close(); return; }
  await p.evaluate(async () => { await DataService.pedirListas(); const H = hoy(), me = miUsuario();
    St.ini.push({ id: 'PRJ-779', tipo: 'Proyecto', titulo: 'Con hitos', fase: 'Ejecución', estado: 'En curso', rag: 'Verde', prioridad: 'Alta', lider: me, area: 'BISE', avance: 40, presupuesto: 10, creada: addD(H, -60), actualizada: H, inicioPlan: addD(H, -60), finPlan: addD(H, 90), est: [], tags: [], deps: [], hist: [] });
    for (let k = 1; k <= 7; k++) St.hitos.push({ id: 'HIT-79' + k, ini: 'PRJ-779', nombre: 'Hito ' + k, fase: 'Ejecución', fecha: addD(H, 200 + k), completado: k === 1, resp: me });
    St.riesgos.push({ id: 'RSK-791', ini: 'PRJ-779', desc: 'Riesgo de prueba', imp: 4, prob: 4, dueno: me, estado: 'Abierto' });
    await sembrarSt(); });
  const texto = async sel => { await p.waitForFunction(s => { const e = document.querySelector(s); return e && !e.innerText.includes('Cargando'); }, sel, { timeout: 20000 }); await p.waitForTimeout(800); return p.evaluate(s => document.querySelector(s).innerText, sel); };
  const tarjetas = async () => { await p.evaluate(() => { go('proyectos'); Acts.imode({ m: 'cards' }); }); return texto('#main'); };
  const mes = async () => { await p.evaluate(() => go('calendario')); await texto('#main'); await p.evaluate(() => document.querySelector('[data-act="calmodal"]').click()); const t = await texto('#cal-mbody'); await p.evaluate(() => document.querySelector('[data-act="mclose"]').click()); return t; };
  const fase = k => async () => { await p.evaluate(k => { go('fases'); Object.assign(F('fases', {}), { tab: k, id: 'PRJ-779' }); render(); }, k); return texto('#main'); };
  const tabla = async () => { await p.evaluate(() => go('portfolio')); await texto('#main'); await p.evaluate(() => { Object.assign(F('portfolio', {}), { tipo: 'Proyecto', cols: ['id', 'titulo', 'afase', 'hitosn', 'hito'] }); UI.sx = true; render(); }); return texto('#main'); };
  const CASOS = { tabla, tarjetas, mes, linea: fase('linea'), tablero: fase('tablero'), riesgos: fase('riesgos') };
  const correr = async () => { const o = {}; for (const [k, fn] of Object.entries(CASOS)) { o[k] = await fn(); } return o; };
  const con = await correr();
  await p.close(); await abrir(); await p.goto(URL); await p.waitForTimeout(1500); await listo();
  const hitosAlAbrir = await p.evaluate(() => St.hitos.filter(h => h.ini === 'PRJ-779').length); if (hitosAlAbrir === 7) errs.push('la prueba no vale: los ' + hitosAlAbrir + ' hitos ya estaban en el navegador');
  const sin = await correr();
  for (const k of Object.keys(con)) if (sin[k] !== con[k]) { const a = con[k].split('\n'), z = sin[k].split('\n'), i = a.findIndex((x, n) => x !== z[n]); errs.push(k + ' difiere en la línea ' + i + ': ' + JSON.stringify([a.slice(i, i + 4), z.slice(i, i + 4)])); }
  if (!await p.evaluate(() => DataService.sinListas)) errs.push('quedaron las listas cargadas');
  console.log(errs.length ? 'FALLA mes-y-tarjetas ' + errs.join(' | ') : 'OK mes-y-tarjetas'); await b.close(); process.exit(errs.length ? 1 : 0);
})().catch(e => { console.log('FALLA mes-y-tarjetas ' + e.message.replace(/\n/g, ' | ').slice(0, 600)); process.exit(1); });
