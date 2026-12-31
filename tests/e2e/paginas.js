// Pantallas con lectura por página (servidor con apih_lista_*): piden solo lo que muestran. Sin esa capacidad, la prueba no aplica.
const { chromium, launchOpts } = require('./_pw');
const URL = process.env.APIH_URL || 'http://localhost:8765/demo/index.html';
(async () => {
  const b = await chromium.launch(launchOpts), p = await b.newPage({ viewport: { width: 1280, height: 900 } }); const errs = []; p.on('pageerror', e => errs.push(e.message)); p.on('console', m => { if (/:(propuestas|riesgos|hitos|compromisos|cambios|decisiones):/.test(m.text())) errs.push(m.text()); });
  await p.addInitScript(() => localStorage.setItem('apih_tour22', '1'));
  const pide = []; p.on('request', r => { const m = r.url().match(/(?:comandos|rpc)\/(apih_lista_\w+)/); if (m) pide.push({ c: m[1], f: (r.postDataJSON() || {}).p_filtros || {} }); });
  await p.goto(URL); await p.waitForTimeout(1500);
  if (!await p.evaluate(() => !!(DataService.svc && DataService.svc.paginas))) { console.log('OK paginas (no aplica: sin lectura por página)'); await b.close(); return; }
  const r = {};
  const ini = await p.evaluate(async () => (await cmdServidor('apih_guardar_iniciativa', { p_tipo: 'Proyecto', p_datos: { titulo: 'Paginada', lider: miUsuario(), area: 'BISE', motivoAlta: 'prueba', inicioPlan: hoy(), finPlan: addD(hoy(), 200) } })).id);
  await p.evaluate(async ini => { for (let k = 0; k < 105; k++) await DataService.svc.rpc('apih_guardar_hito', { p_datos: { ini, nombre: 'Entrega ' + String(k).padStart(3, '0'), fecha: addD(hoy(), 10 + k) } }); await DataService.refresh(false, true); }, ini);
  await p.evaluate(() => go('hitos')); await p.waitForFunction(() => document.querySelectorAll('tr[data-t="hito"]').length === 100);
  r.primera = pide.some(x => x.c === 'apih_lista_hitos');
  await p.click('[data-act="pagmas"]'); await p.waitForFunction(() => document.querySelectorAll('tr[data-t="hito"]').length > 100);
  r.mas = true;
  await p.fill('input[data-key="h-q"]', 'Entrega 104'); await p.press('input[data-key="h-q"]', 'Tab'); await p.waitForFunction(() => document.querySelectorAll('tr[data-t="hito"]').length === 1);
  r.busca = pide.at(-1).f.q === 'Entrega 104';
  const id = await p.evaluate(() => document.querySelector('tr[data-t="hito"]').dataset.id);
  await p.click('tr[data-t="hito"] input[type="checkbox"]'); await p.waitForFunction(() => /Completado/.test((document.querySelector('tr[data-t="hito"] .pill') || {}).textContent || ''), null, { timeout: 10000 });
  r.guarda = await p.evaluate(async id => (await DataService.svc.porCodigo(['APIH_Hitos'], [id])).filas[0].registro.completado === true, id);   // se pregunta al servidor: tras guardar, el navegador puede no conservar la fila
  // las demás listas: cada pantalla pide la suya y muestra lo que devuelve el servidor
  await p.evaluate(async ini => {
    const g = (c, a) => DataService.svc.rpc(c, a);
    await g('apih_guardar_riesgo', { p_datos: { ini, desc: 'Riesgo paginado', cat: 'Proveedor', prob: 3, imp: 3, dueno: miUsuario(), estado: 'Abierto' } });
    await g('apih_guardar_decision', { p_datos: { ini, titulo: 'Decisión paginada', tipo: 'Acelerar', solicita: miUsuario(), limite: addD(hoy(), 5) } });
    await g('apih_guardar_compromiso', { p_datos: { ini, texto: 'Compromiso paginado', resp: miUsuario(), de: miUsuario(), limite: addD(hoy(), 5) } });
    await g('apih_solicitar_cambio', { p_ini: ini, p_tipo: 'Alcance', p_desc: 'Cambio paginado', p_motivo: 'prueba' });
    await g('apih_comentar', { p_ini: ini, p_texto: 'Nota paginada', p_tema: null });
    await DataService.refresh(false, true);
  }, ini);
  for (const [vista, texto] of [['riesgos', 'Riesgo paginado'], ['decisiones', 'Decisión paginada'], ['compromisos', 'Compromiso paginado'], ['cambios', 'Cambio paginado'], ['bitacora', 'Nota paginada']]) {
    await p.evaluate(v => go(v), vista);
    try { await p.waitForFunction(t => (document.querySelector('#view') || document.body).textContent.includes(t), texto, { timeout: 10000 }); r[vista] = pide.some(x => x.c === 'apih_lista_' + vista); }
    catch (e) { r[vista] = false; }
  }
  await p.evaluate(() => DataService.pedirListas());   // lo que sigue compara contra el cálculo con las listas completas
  // Inicio: las tarjetas del servidor se llenan aunque el navegador no tenga esas filas
  await p.evaluate(() => go('dashboard')); await p.waitForTimeout(1200);
  const tarjetas = () => p.evaluate(() => [...document.querySelectorAll('#main [data-act="sel"]')].map(e => e.dataset.t + ':' + e.dataset.id).filter(x => !x.startsWith('ini:')).sort().join());
  const antes = await tarjetas();
  await p.evaluate(() => { St.hitos = []; St.riesgos = []; St.decisiones = []; render(); });
  try { await p.waitForFunction(a => [...document.querySelectorAll('#main [data-act="sel"]')].map(e => e.dataset.t + ':' + e.dataset.id).filter(x => !x.startsWith('ini:')).sort().join() === a, antes, { timeout: 10000 }); r.inicioPorCodigo = antes.length > 0; }
  catch (e) { r.inicioPorCodigo = false; }
  await p.evaluate(() => DataService.refresh(false, true)); await p.waitForTimeout(800);
  // tabla de Iniciativas: mismas filas y mismo pie que con la carga completa
  const foto = () => p.evaluate(() => ({ filas: [...document.querySelectorAll('tbody tr[data-t="ini"]')].map(t => t.dataset.id), pie: document.querySelector('table.tbl tfoot').textContent.replace(/\s+/g, ' ').trim() }));
  await p.evaluate(() => go('portfolio'));
  await p.waitForFunction(() => document.querySelector('tbody tr[data-t="ini"]'), null, { timeout: 10000 });
  r.portfolio = pide.some(x => x.c === 'apih_lista_portafolio');
  const srv = await foto();
  await p.evaluate(() => { Object.defineProperty(DataService.svc, 'paginas', { get: () => false, configurable: true }); render(); });
  const local = await foto();
  await p.evaluate(() => { delete DataService.svc.paginas; render(); });
  r.portfolioIgual = JSON.stringify(srv) === JSON.stringify(local);
  if (!r.portfolioIgual) console.log(JSON.stringify({ srv, local }));
  // tablero por fase: mismas columnas, conteos y tarjetas que con la carga completa
  const tablero = () => p.evaluate(() => [...document.querySelectorAll('.kcol')].map(c => [c.dataset.fase, c.querySelector('.k-h').textContent.replace(/\s+/g, ' ').trim(), [...c.querySelectorAll('.icard')].map(x => x.dataset.id).sort()]));
  await p.evaluate(() => go('proyectos'));
  await p.waitForFunction(() => document.querySelector('.kcol .icard'), null, { timeout: 10000 });
  r.tablero = pide.some(x => x.c === 'apih_lista_tablero');
  const tsrv = await tablero();
  await p.evaluate(() => { Object.defineProperty(DataService.svc, 'paginas', { get: () => false, configurable: true }); render(); });
  const tlocal = await tablero();
  await p.evaluate(() => { delete DataService.svc.paginas; render(); });
  r.tableroIgual = JSON.stringify(tsrv) === JSON.stringify(tlocal);
  if (!r.tableroIgual) console.log(JSON.stringify({ tsrv, tlocal }));
  // Gantt y Fases: mismas iniciativas y en el mismo orden que con la carga completa
  for (const [vista, fila] of [['gantt', '.g-lr'], ['fases', '.fz-tg']]) {
    const lee = () => p.evaluate(s => [...document.querySelectorAll(s)].map(x => x.dataset.id), fila);
    await p.evaluate(v => go(v), vista);
    await p.waitForFunction(s => document.querySelector(s), fila, { timeout: 10000 });
    const desdeServidor = await lee();
    await p.evaluate(() => { Object.defineProperty(DataService.svc, 'paginas', { get: () => false, configurable: true }); render(); });
    const completa = await lee();
    await p.evaluate(() => { delete DataService.svc.paginas; render(); });
    r[vista] = pide.some(x => x.c === 'apih_lista_cronograma') && JSON.stringify(desdeServidor) === JSON.stringify(completa);
    if (!r[vista]) console.log(vista, JSON.stringify({ desdeServidor, completa }));
  }
  // Roadmap: mismos carriles, totales y tarjetas que con la carga completa
  {
    const lee = () => p.evaluate(() => [...document.querySelectorAll('.r-lh, .r-head, .rcard, .toolbar .mut')].map(x => x.dataset.id || x.textContent.replace(/\s+/g, ' ').trim()));
    await p.evaluate(() => go('roadmap'));
    await p.waitForFunction(() => document.querySelector('.rcard'), null, { timeout: 10000 });
    const desdeServidor = await lee();
    await p.evaluate(() => { Object.defineProperty(DataService.svc, 'paginas', { get: () => false, configurable: true }); render(); });
    const completa = await lee();
    await p.evaluate(() => { delete DataService.svc.paginas; render(); });
    r.roadmap = pide.some(x => x.c === 'apih_lista_roadmap') && JSON.stringify(desdeServidor) === JSON.stringify(completa);
    if (!r.roadmap) console.log('roadmap', JSON.stringify({ desdeServidor, completa }));
  }
  // Calendario: mismas celdas, detalle y totales que con la carga completa
  {
    const lee = () => p.evaluate(() => ({ celdas: [...document.querySelectorAll('.cal.fit .cd')].map(x => x.textContent.replace(/\s+/g, ' ').trim()), lista: [...document.querySelectorAll('.cal-side .row')].map(x => x.textContent.replace(/\s+/g, ' ').trim()).sort(), total: (document.querySelector('#app').textContent.match(/(\d+ de )?\d+ eventos(?! en)/) || [''])[0] }));
    // a fin de mes los hitos sembrados caen todos en el mes siguiente: uno con fecha de hoy asegura contenido
    await p.evaluate(async ini => { await DataService.svc.rpc('apih_guardar_hito', { p_datos: { ini, nombre: 'Entrega de hoy', fecha: hoy() } }); await DataService.refresh(false, true); }, ini);
    await p.evaluate(() => go('calendario'));
    await p.waitForFunction(() => document.querySelector('.cal-side .row'), null, { timeout: 10000 });
    const desdeServidor = await lee();
    await p.evaluate(() => { Object.defineProperty(DataService.svc, 'paginas', { get: () => false, configurable: true }); render(); });
    const completa = await lee();
    await p.evaluate(() => { delete DataService.svc.paginas; render(); });
    r.calendario = pide.some(x => x.c === 'apih_lista_calendario') && JSON.stringify(desdeServidor) === JSON.stringify(completa);
    if (!r.calendario) console.log('calendario', JSON.stringify({ desdeServidor, completa }));
  }
  // Comité: las mismas sugerencias que con la carga completa
  {
    const lee = () => p.evaluate(() => [...document.querySelectorAll('[data-act="csug"]')].map(x => x.dataset.ini));
    await p.evaluate(async () => { const r = await cmdServidor('apih_guardar_iniciativa', { p_tipo: 'Proyecto', p_datos: { titulo: 'En rojo', lider: miUsuario(), area: 'BISE', motivoAlta: 'prueba', rag: 'Rojo', inicioPlan: hoy(), finPlan: addD(hoy(), 90) } }); await DataService.refresh(false, true); return r; });
    await p.evaluate(() => { St.comites.push({ id: 'COM-E2E', nombre: 'Prueba', fecha: hoy(), hora: '10:00', lugar: 'Sala', estado: 'Programado', participantes: [], temas: [], decisiones: [], acciones: [], compromisos: [] }); F('comite', {}).sel = 'COM-E2E'; go('comite'); });
    await p.waitForTimeout(1500);
    const desdeServidor = await lee();
    await p.evaluate(() => { Object.defineProperty(DataService.svc, 'paginas', { get: () => false, configurable: true }); render(); });
    const completa = await lee();
    await p.evaluate(() => { delete DataService.svc.paginas; render(); });
    r.comite = completa.length > 0 && pide.some(x => x.c === 'apih_lista_portafolio' && x.f.fase === 'Aprobación') && JSON.stringify(desdeServidor) === JSON.stringify(completa);
    if (!r.comite) console.log('comite', JSON.stringify({ desdeServidor, completa }));
    console.log('sugerencias comité:', completa.length);
    // decisiones del acta que el navegador no tiene: llegan por código (se cita la creada más arriba en esta prueba)
    const citada = await p.evaluate(() => { const d = St.decisiones.find(x => x.titulo === 'Decisión paginada'); St.comites.push({ id: 'COM-E2E2', nombre: 'Acta', fecha: hoy(), hora: '10:00', lugar: 'Sala', estado: 'Programado', participantes: [], temas: [], decisiones: [d.id], acciones: [], compromisos: [] }); F('comite', {}).sel = 'COM-E2E2'; St.decisiones = St.decisiones.filter(x => x !== d); St.comites.at(-1).temas = [{ t: 'Tema citado', ini: d.ini }]; St.ini = St.ini.filter(i => i.id !== d.ini); go('comite'); render(); return d.id; });
    r.actaPorCodigo = await p.waitForFunction(id => document.querySelector('[data-t="dec"][data-id="' + id + '"]')?.textContent.includes('Decisión paginada'), citada, { timeout: 10000 }).then(() => true, () => false);
    // y la iniciativa que la agenda cita, con su título y en la sección que corresponde
    r.agendaPorCodigo = await p.waitForFunction(() => [...document.querySelectorAll('.com-d .card')].some(x => /Proyectos en seguimiento/.test(x.textContent) && /Tema citado/.test(x.textContent) && x.querySelector('[data-t="ini"]')?.textContent === 'Paginada'), null, { timeout: 10000 }).then(() => true, () => false);
    r.agendaPorCodigo = r.agendaPorCodigo && pide.some(x => x.c === 'apih_lista_registros' && x.f.listas.includes('APIH_Proyectos'));
    r.actaPorCodigo = r.actaPorCodigo && pide.some(x => x.c === 'apih_lista_registros' && x.f.ids.includes(citada));
    // el panel de una decisión, un hito y un riesgo que el navegador no tiene: se piden y se pueden editar
    r.panelPorCodigo = true;
    for (const [t, coll, campo] of [['dec', 'decisiones', 'titulo'], ['hito', 'hitos', 'nombre'], ['risk', 'riesgos', 'desc']]) {
      await p.evaluate(async () => { await DataService.refresh(false, true); });
      const x = await p.evaluate(([t, coll, campo]) => { const x = St[coll][0]; St[coll] = St[coll].filter(y => y !== x); Acts.sel({ t, id: x.id }); return { id: x.id, txt: x[campo] }; }, [t, coll, campo]);
      r.panelPorCodigo = r.panelPorCodigo && await p.waitForFunction(x => document.querySelector('#panel .pn-h h3')?.textContent === x.txt, x, { timeout: 10000 }).then(() => true, () => false);
      await p.click('#panel [data-act="edit"]');
      r.panelPorCodigo = r.panelPorCodigo && await p.waitForSelector('#modal', { timeout: 5000 }).then(() => true, () => false);
      await p.evaluate(() => { Acts.mclose(); Acts.panelx(); });
    }
    // una iniciativa que el navegador no tiene: panel y ficha la traen con lo suyo
    await p.evaluate(async () => { await DataService.refresh(false, true); });
    const antes = await p.evaluate(() => { const i = St.ini.find(x => x.titulo === 'Paginada'), n = k => St[k].filter(x => x.ini === i.id).length; const out = { id: i.id, titulo: i.titulo, hitos: n('hitos'), riesgos: n('riesgos'), dec: n('decisiones') }; St.ini = St.ini.filter(x => x !== i); ['hitos', 'riesgos', 'decisiones', 'compromisos', 'cambios', 'bitacora'].forEach(k => { St[k] = St[k].filter(x => x.ini !== i.id); }); Acts.sel({ t: 'ini', id: i.id }); return out; });
    const contar = () => p.evaluate(id => ({ hitos: St.hitos.filter(x => x.ini === id).length, riesgos: St.riesgos.filter(x => x.ini === id).length, dec: St.decisiones.filter(x => x.ini === id).length }), antes.id);
    r.panelIniPorCodigo = await p.waitForFunction(t => document.querySelector('#panel h3')?.textContent.includes(t), antes.titulo, { timeout: 10000 }).then(() => true, () => false);
    const despues = await contar();
    r.panelIniPorCodigo = r.panelIniPorCodigo && despues.hitos === antes.hitos && despues.riesgos === antes.riesgos && despues.dec === antes.dec;
    await p.evaluate(async id => { Acts.panelx(); await DataService.refresh(false, true); St.ini = St.ini.filter(x => x.id !== id); Acts.ficha({ id }); }, antes.id);
    r.fichaPorCodigo = await p.waitForFunction(t => document.querySelector('#app')?.textContent.includes(t) && !document.querySelector('#app .empty[aria-live]') && St.ini.some(x => x.titulo === t), antes.titulo, { timeout: 10000 }).then(() => true, () => false);
    r.fichaPorCodigo = r.fichaPorCodigo && pide.some(x => x.c === 'apih_lista_ficha' && x.f.ini === antes.id);
    // búsqueda global: la responde el servidor, por inicio de palabra y por código, aunque el navegador no lo tenga
    await p.evaluate(async () => { Acts.panelx(); go('hitos'); await DataService.refresh(false, true); });
    const g = await p.evaluate(() => { const i = St.ini.find(x => x.titulo === 'Paginada'), d = St.decisiones.find(x => x.ini === i.id); St.ini = St.ini.filter(x => x !== i); St.decisiones = St.decisiones.filter(x => x !== d); return { ini: i.id, dec: d.id }; });
    const busca = async (q, sel) => { await p.fill('#gs', ''); await p.fill('#gs', q); return p.waitForSelector('#gsres.open ' + sel, { timeout: 10000 }).then(() => true, () => false); };
    r.busquedaTitulo = await busca('pagin', `[data-t="ini"][data-id="${g.ini}"]`);
    r.busquedaCodigo = await busca(g.dec, `[data-t="dec"][data-id="${g.dec}"]`);
    r.busquedaInicio = await busca('aginada', '.empty-s');
    r.busquedaTitulo = r.busquedaTitulo && await busca('pagin', `[data-t="ini"][data-id="${g.ini}"]`);
    await p.click(`#gsres [data-t="ini"][data-id="${g.ini}"]`);
    r.busquedaAbre = await p.waitForFunction(() => document.querySelector('#panel h3')?.textContent.includes('Paginada'), null, { timeout: 10000 }).then(() => true, () => false);
    // presentaciones: sobre 200 iniciativas no se arma y se avisa
    await p.evaluate(() => { const b = St.ini.find(x => x.tipo === 'Proyecto'); for (let k = 0; k < 201; k++) St.ini.push({ ...b, id: 'PRJ-T' + k, inPres: true, estado: 'En curso' }); go('presentaciones'); });
    r.topeAvisa = await p.waitForSelector('[data-tope]', { timeout: 20000 }).then(() => true, () => false);
    await p.evaluate(() => Acts.presdl());
    r.topeNoExporta = await p.waitForFunction(() => document.body.textContent.includes('hasta 200 iniciativas'), null, { timeout: 5000 }).then(() => true, () => false);
    await p.evaluate(() => { St.ini = St.ini.filter(x => !x.id.startsWith('PRJ-T')); go('presentaciones'); });
    r.topeBajoArma = await p.waitForSelector('#deckstage', { timeout: 20000 }).then(() => true, () => false);
    // lo que calcula el navegador: se apaga la lectura del servidor para comparar
    const enNavegador = si => p.evaluate(v => v ? Object.defineProperty(DataService.svc, 'paginas', { value: false, configurable: true }) : delete DataService.svc.paginas, si);
    // contadores del menú: el servidor entrega lo mismo que hoy calcula la pantalla, sin filtro, por área y por persona
    await p.evaluate(async () => {
      await DataService.svc.rpc('apih_guardar_compromiso', { p_datos: { texto: 'Vencido', resp: miUsuario(), de: miUsuario(), limite: addD(hoy(), -3) } });
      const ini = St.ini.find(x => x.titulo === 'Paginada').id;
      await DataService.svc.rpc('apih_guardar_riesgo', { p_datos: { ini, desc: 'Crítico', cat: 'Proveedor', prob: 5, imp: 5, dueno: miUsuario(), estado: 'Abierto', mit: 'Plan de prueba' } });
      await DataService.svc.rpc('apih_guardar_hito', { p_datos: { ini, nombre: 'Atrasado', fecha: addD(hoy(), -10) } });
      await DataService.svc.rpc('apih_guardar_decision', { p_datos: { ini, titulo: 'Pendiente de contar', tipo: 'Acelerar', solicita: miUsuario(), limite: addD(hoy(), 5) } });
      await DataService.refresh(false, true);
    });
    await p.waitForTimeout(1500);
    await enNavegador(true);
    r.contadores = await p.evaluate(async () => {
      const malos = [], antes = [St.cfg.areaGlobal, FL.resp];
      for (const [area, persona] of [['Todas', ''], ['BISE', ''], ['Todas', miUsuario()], ['Todas', 'Nadie']]) {
        St.cfg.areaGlobal = area; FL.resp = persona; ppInval();
        const s = await DataService.svc.rpc('apih_contadores', { p_filtros: { area, persona } });
        for (const k of Object.keys(s)) if (s[k] !== navBadge(k)) malos.push([area, persona, k, s[k], navBadge(k)].join(':'));
      }
      St.cfg.areaGlobal = antes[0]; FL.resp = antes[1]; ppInval();
      const base = await DataService.svc.rpc('apih_contadores', { p_filtros: {} });
      return malos.length ? malos.join(' ') : [base.riesgos, base.compromisos, base.hitos, base.decisiones].every(n => n > 0) || JSON.stringify(base);
    });
    // Salud del portfolio: sobre 200 proyectos se dibujan los peores (rojos primero) y las cifras cuentan todos
    r.topeSalud = await p.evaluate(() => {
      const base = St.ini.find(x => x.tipo === 'Proyecto'), antes = St.ini;
      St.ini = [...antes, ...Array.from({ length: 230 }, (_, k) => ({ ...base, id: 'PRJ-S' + k, estado: 'En curso', rag: k < 220 ? 'Verde' : 'Rojo' }))];
      go('dashboard');
      const t = [...document.querySelectorAll('.dsal .tile')], aviso = !!document.querySelector('[data-tope-salud]');
      const rojos = +[...document.querySelectorAll('.dsal .rleg span')].find(x => x.textContent.startsWith('Rojo')).querySelector('b').textContent;
      const ok = t.length === 200 && aviso && rojos >= 10 && t.slice(0, 10).every(x => x.getAttribute('aria-label').includes('— Rojo'));
      St.ini = antes; go('dashboard');
      return ok && !document.querySelector('[data-tope-salud]');
    });
    // Inicio: el servidor entrega las mismas cifras y listas que la pantalla, sin filtro, por área y por persona
    r.inicio = await p.evaluate(async () => {
      const malos = [], antes = [St.cfg.areaGlobal, FL.resp];
      for (const [area, persona] of [['Todas', ''], ['BISE', ''], ['Todas', miUsuario()], ['Todas', 'Nadie']]) {
        St.cfg.areaGlobal = area; FL.resp = persona; ppInval(); go('dashboard');
        const s = await DataService.svc.rpc('apih_inicio', { p_filtros: { area, persona } });
        const K = kpis(), L = scope(), live = L.filter(isLive), P = scopeP();
        // los montos no se calculan en el navegador: el conjunto de la pantalla se pide a apih_finanzas y debe coincidir con apih_inicio
        const fa = await DataService.svc.finanzas(L.map(i => i.id), ''), fb = await DataService.svc.finanzas(P.filter(isLive).map(i => i.id), '');
        const M = { pres: fa.montos.pres, gas: fa.montos.gas, beneficio: fa.montos.beneficio, fin: fa.montos.fin, presPipe: fb.montos.pres, valorPipe: fb.montos.beneficio, finPipe: fb.montos.fin };
        const ids = q => [...document.querySelectorAll(q)].map(x => x.dataset.id);
        const txt = v => JSON.stringify(v, (k, x) => x && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.entries(x).filter(e => e[1] !== 0).sort()) : x);
        const par = (n, a, b) => { if (txt(a) !== txt(b)) malos.push(area + '/' + persona + ' ' + n + ' ' + txt(a) + ' ≠ ' + txt(b)); };
        for (const k of Object.keys(s.kpis)) par(k, s.kpis[k], K[k]);
        for (const k of Object.keys(s.montos)) par(k, s.montos[k], M[k]);
        for (const e of new Set([...L, ...P].map(i => i.estado))) par('estado ' + e, (s.estados.proyectos[e] || 0) + (s.estados.propuestas[e] || 0), [...L, ...P].filter(i => i.estado === e).length);
        for (const f of new Set(live.map(i => i.fase))) par('fase ' + f, s.fases.proyectos[f] || 0, live.filter(i => i.fase === f).length);
        par('abiertos', s.riesgos.abiertos, RIESGOS().filter(r => riesgoAbierto(r) && (!byId(r.ini) || (isLive(byId(r.ini)) && inArea(byId(r.ini))))).length);
        par('topRiesgos', s.riesgos.top, ids('.dcf [data-act="sel"][data-t="risk"]'));
        par('criticos', s.criticos, ids('.mini tbody tr'));
        par('hitos', s.hitos.proximos, ids('.tb-hitos [data-t="hito"]'));
        par('decisiones', s.decisiones.primeras, ids('.tb-dec [data-t="dec"]'));
        par('salud', s.salud.ids, ids('.dsal .tile'));
        par('trimestres', s.trimestres.map(q => q.n), [...document.querySelectorAll('.qrow span')].map(x => parseInt(x.textContent, 10) || 0));
      }
      St.cfg.areaGlobal = antes[0]; FL.resp = antes[1]; ppInval(); go('dashboard');
      return malos.join(' | ') || true;
    });
    // la pantalla pintada con las lecturas del servidor es la misma que calculada en el navegador, con sus contadores
    r.inicioPantalla = true;
    for (const [area, persona] of [['Todas', ''], ['BISE', ''], ['Todas', 'Nadie']]) {
      const pintar = async local => {
        await enNavegador(local);
        await p.evaluate(([a, q]) => { St.cfg.areaGlobal = a; FL.resp = q; ppInval(); go('proyectos'); go('dashboard'); }, [area, persona]);
        await p.waitForSelector('#main .kpis', { timeout: 20000 });
        await p.waitForTimeout(800);
        return p.evaluate(() => [document.querySelector('#main').innerHTML, [...document.querySelectorAll('#side a.nav em')].map(x => x.closest('a').dataset.v + ':' + x.textContent).join(' ')].join('\n'));
      };
      const local = await pintar(true), servidor = await pintar(false);
      if (local !== servidor) { let k = 0; while (local[k] === servidor[k]) k++; r.inicioPantalla = false; errs.push(area + '/' + persona + ' local «' + local.slice(k - 80, k + 80) + '» servidor «' + servidor.slice(k - 80, k + 80) + '»'); }
    }
    // Capacidad: la misma pantalla y el mismo CSV con la lectura del servidor, con una propuesta candidata
    await p.evaluate(async () => {
      await cmdServidor('apih_guardar_iniciativa', { p_tipo: 'Propuesta', p_datos: { titulo: 'Candidata capacidad', area: 'BISE', lider: miUsuario(), motivoAlta: 'prueba' } });
      await cmdServidor('apih_transicion', { p_id: St.ini.find(x => x.titulo === 'Candidata capacidad').id, p_fase: 'Aprobación', p_forzar: true, p_motivo: 'prueba', p_nota: 'prueba' });
    });
    r.capacidadPantalla = true;
    for (const [area, persona] of [['Todas', ''], ['BISE', ''], ['Todas', '__yo'], ['Todas', 'Nadie']]) {
      const pintar = async local => {
        await enNavegador(local);
        await p.evaluate(([a, q]) => { St.cfg.areaGlobal = a; FL.resp = q === '__yo' ? miUsuario() : q; ppInval(); go('proyectos'); go('capacidad'); }, [area, persona]);
        await p.waitForSelector('#main .cp-k', { timeout: 20000 });
        await p.waitForTimeout(500);
        // la primera persona desplegada muestra sus proyectos
        if (await p.$('#main .cp-p')) { await p.evaluate(() => { const b = document.querySelector('#main .cp-p'); if (b.getAttribute('aria-expanded') !== 'true') b.click(); }); await p.waitForSelector('#main .cp-pl', { timeout: 20000 }); await p.waitForTimeout(300); }
        return p.evaluate(() => document.querySelector('#main').innerHTML);
      };
      const local = await pintar(true), servidor = await pintar(false);
      if (local !== servidor) { let k = 0; while (local[k] === servidor[k]) k++; r.capacidadPantalla = false; errs.push('capacidad ' + area + '/' + persona + ' local «' + local.slice(k - 80, k + 80) + '» servidor «' + servidor.slice(k - 80, k + 80) + '»'); }
    }
    r.capacidadCandidata = await p.evaluate(async () => { St.cfg.areaGlobal = 'Todas'; FL.resp = ''; ppInval(); const d = await DataService.svc.capacidad({}); return (d.candidatas.some(x => x.titulo === 'Candidata capacidad') && d.gente.length > 0) || JSON.stringify({ c: d.candidatas, g: d.gente.length, i: St.ini.filter(x => x.titulo === 'Candidata capacidad').map(x => [x.tipo, x.fase, x.estado, x.area]) }); });
    // un ajuste guardado cambia las cifras: la capacidad nueva llega sin recargar
    await p.evaluate(() => { go('capacidad'); });
    await p.waitForSelector('#main .cp-in', { timeout: 20000 });
    await p.evaluate(() => { const i = document.querySelector('#main .cp-in'); i.value = 9; i.dispatchEvent(new Event('change', { bubbles: true })); });
    r.capacidadAjuste = await p.waitForFunction(() => { const i = document.querySelector('#main .cp-in'); return !!i && i.value === '9'; }, null, { timeout: 5000 }).then(() => p.waitForTimeout(2500)).then(() => p.evaluate(async () => document.querySelector('#main .cp-in').value === '9' && (await DataService.svc.capacidad({})).gente.some(x => x.cap === 9)), () => false);
    // Hoja de ruta: la lista del servidor es la misma que la del navegador, con niveles de atención y filtro
    await p.evaluate(async () => {
      const ids = St.ini.filter(x => x.tipo !== 'Propuesta').slice(0, 2).map(x => x.id).concat(St.ini.find(x => x.titulo === 'Candidata capacidad').id);
      for (const [k, id] of ids.entries()) await cmdServidor('apih_hoja_ruta_guardar', { p_id: id, p_datos: { prioritaria: true, atencion: k === 1 ? 'Urgencia actual' : '' } });
    });
    r.hojaRutaPantalla = true;
    for (const [area, persona] of [['Todas', ''], ['BISE', ''], ['Todas', 'Nadie']]) {
      const pintar = async local => {
        await enNavegador(local);
        await p.evaluate(([a, q]) => { St.cfg.areaGlobal = a; FL.resp = q; ppInval(); go('proyectos'); go('hojaruta'); }, [area, persona]);
        await p.waitForSelector('#main .hr-wrap, #main .empty', { timeout: 20000 });
        await p.waitForTimeout(500);
        return p.evaluate(() => [...document.querySelectorAll('#main .hr-item')].map(x => x.dataset.id).join(',') + '|' + (document.querySelector('#main .hr-t') || {}).innerHTML);
      };
      const local = await pintar(true), servidor = await pintar(false);
      if (local !== servidor || (persona === '' && area === 'Todas' && !local.split('|')[0].includes(','))) { r.hojaRutaPantalla = false; errs.push('hoja de ruta ' + area + '/' + persona + ' ' + local.slice(0, 200) + ' ≠ ' + servidor.slice(0, 200)); }
    }
    // Análisis: los hallazgos del servidor son los mismos que los del navegador, con filtros
    r.analisisPantalla = true;
    for (const [area, sev, gr] of [['Todas', 0, ''], ['BISE', 0, ''], ['Todas', 2, ''], ['Todas', 0, 'PMO']]) {
      const pintar = async local => {
        await enNavegador(local);
        await p.evaluate(([a, s, g]) => { St.cfg.areaGlobal = a; FL.resp = ''; ppInval(); Object.assign(F('analisis', {}), { sev: s, gr: g }); go('proyectos'); go('analisis'); }, [area, sev, gr]);
        await p.waitForSelector('#main .finds', { timeout: 20000 });
        await p.waitForTimeout(700);
        return p.evaluate(() => [...document.querySelectorAll('#main .find b')].map(x => x.textContent).join('§') + '|' + [...document.querySelectorAll('#main .chip, #main .a-n, #main .c7 header small')].map(x => x.textContent).join(','));
      };
      const local = await pintar(true), servidor = await pintar(false);
      if (local !== servidor || (area === 'Todas' && !sev && !gr && local.split('|')[0].length < 5)) { r.analisisPantalla = false; errs.push('análisis ' + area + '/' + sev + '/' + gr + ' ' + local.slice(0, 250) + ' ≠ ' + servidor.slice(0, 250)); }
    }
    await p.evaluate(() => Object.assign(F('analisis', {}), { sev: 0, gr: '' }));
    // resumen ejecutivo: el texto con datos del servidor es igual al armado en el navegador, en ambos tonos
    r.resumenEjecutivo = true;
    for (const [area, tono] of [['Todas', 'con'], ['Todas', 'det'], ['BISE', 'det']]) {
      const pintar = async local => {
        await enNavegador(local);
        await p.evaluate(([a, t]) => { St.cfg.areaGlobal = a; FL.resp = ''; ppInval(); UI.exec = { tone: t }; go('proyectos'); go('analisis'); }, [area, tono]);
        await p.waitForFunction(() => { const x = document.querySelector('#main .exec'); return !!x && !x.textContent.includes('Cargando'); }, null, { timeout: 20000 });
        await p.waitForTimeout(700);
        return p.evaluate(() => document.querySelector('#main .exec').textContent);
      };
      const local = await pintar(true), servidor = await pintar(false);
      if (local !== servidor || local.length < 200) { r.resumenEjecutivo = false; let k = 0; while (local[k] === servidor[k] && k < local.length) k++; errs.push('resumen ' + area + '/' + tono + ' ' + local.slice(k - 80, k + 160) + ' ≠ ' + servidor.slice(k - 80, k + 160)); }
    }
    // al guardar, las cifras y el contador del menú se vuelven a pedir
    await p.evaluate(() => { St.cfg.areaGlobal = 'Todas'; FL.resp = ''; ppInval(); go('dashboard'); });
    await p.waitForSelector('#main .kpis', { timeout: 20000 });
    const contador = () => p.evaluate(() => navBadge('decisiones'));
    await p.waitForTimeout(800);
    const decAntes = await contador();
    await p.evaluate(async () => { await cmdServidor('apih_guardar_decision', { p_datos: { ini: St.ini.find(x => x.titulo === 'Paginada').id, titulo: 'Otra pendiente', tipo: 'Acelerar', solicita: miUsuario(), limite: addD(hoy(), 1) } }); });
    r.inicioActualiza = await p.waitForFunction(n => navBadge('decisiones') === n + 1 && [...document.querySelectorAll('.tb-dec .row b')].some(x => x.textContent === 'Otra pendiente'), decAntes, { timeout: 20000 }).then(() => true, () => false);
    if (r.inicio !== true) errs.push('inicio ' + r.inicio), r.inicio = false;
    await p.evaluate(async () => { St.comites = St.comites.filter(x => x.id !== 'COM-E2E2'); await DataService.refresh(false, true); render(); });
  }
  // filtro por iniciativa: se escribe, el servidor sugiere y al elegir se filtra
  await p.evaluate(() => go('hitos')); await p.fill('input[data-key="iniq-hitos"]', 'Pagin');
  await p.waitForFunction(() => document.querySelector('#dl-hitos option[data-id]'), null, { timeout: 10000 });
  const v = await p.evaluate(() => document.querySelector('#dl-hitos option[data-id]').value);
  await p.fill('input[data-key="iniq-hitos"]', v); await p.waitForTimeout(600);
  r.filtroIni = pide.some(x => x.c === 'apih_lista_iniciativas') && pide.filter(x => x.c === 'apih_lista_hitos').at(-1).f.ini === ini;
  if (r.contadores !== true) errs.push('contadores ' + r.contadores), r.contadores = false;
  const ok = !errs.length && Object.values(r).every(v => v === true);
  console.log(ok ? 'OK paginas' : 'FALLA paginas ' + Object.keys(r).filter(k => r[k] !== true).map(k => k + ':' + r[k]).join(',') + ' ' + errs.join('|')); await b.close(); process.exit(ok ? 0 : 1);
})().catch(e => { console.log('FALLA paginas ' + e.message.replace(/\n/g, ' | ').slice(0, 600)); process.exit(1); });
