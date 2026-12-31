#!/usr/bin/env node
// Regresión e2e: levanta el servidor local (SPA + API reales, almacén en memoria, acceso de desarrollo) y corre cada prueba con Playwright.
// SOLO=a,b  corre un subconjunto · PORT=8765  cambia el puerto. Código de salida ≠ 0 si algo falla.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
const RAIZ = path.join(path.dirname(fileURLToPath(import.meta.url)), '..'), PUERTO = Number(process.env.PORT ?? 8765), BASE = `http://localhost:${PUERTO}`;
const PRUEBAS = ['roi-moneda', 'vista-previa', 'diferidos', 'columnas-sin-listas', 'vistas-sin-listas', 'cartera-sin-listas', 'persona-panel', 'persona-sin-listas', 'sondeo-cambios', 'cocina-sin-listas', 'analisis-bloques', 'acciones-iniciativa', 'compromisos-sueltos', 'editar-suelto', 'ficha-suelta', 'listas-al-usar', 'responsables-srv', 'paginas', 'espera-srv', 'parcial-srv', 'buscador-form', 'recorrido1', 'sin-externos', 'xss1', 'exportar1', 'imp3', 'fin1', 'fz1', 't13', 't43', 'avisos-srv', 'resumen-srv', 'personas-srv', 'mision-srv', 'carga-srv', 'semanal-srv', 'comentarios-srv', 'ajuste-srv', 'usuarios-srv', 'residuales-srv', 'cap2', 'r1', 'c4', 'imp1', 'imp2', 'cfgu1', 'aprob-srv', 'cmd-srv', 'ciclo1', 'etapa-plan', 'reporte-hitos', 'campo-srv', 'permisos-srv', 'acu-srv', 'comite-srv', 'calculos-srv', 'ps1', 'sf1', 'grid1', 'rsem1', 'foco1', 'form1', 'cierre1', 'hojaruta', 'desc1', 'cam1', 'his1', 'guardado1', 'concurrencia1', 'instante1', 'metodo1', 'importaciones', 'hallazgos41'];
const env = { ...process.env, TZ: 'America/Santiago', APIH_PRUEBAS: '1', CAPTURA_CLAVES: '1', LOG_LEVEL: 'warn', PORT: String(PUERTO) };
const srv = spawn(path.join(RAIZ, 'api/node_modules/.bin/tsx'), [path.join(RAIZ, 'tools/servir-local.mts')], { env, stdio: ['ignore', 'pipe', 'inherit'] });
let salida = ''; srv.stdout.on('data', d => { salida += d; });
const esperar = async () => { for (let i = 0; i < 100; i++) { try { if ((await fetch(BASE + '/salud')).ok) return; } catch { /* aún no */ } await new Promise(r => setTimeout(r, 200)); } throw new Error('el servidor local no arrancó: ' + salida); };
const correr = t => new Promise(ok => {
  let so = '', se = ''; const h = spawn('node', [path.join(RAIZ, 'tests/e2e', t + '.js')], { cwd: os.tmpdir(), env: { ...env, APIH_URL: BASE + '/demo/index.html', APIH_BACKEND_URL: BASE } });
  const k = setTimeout(() => h.kill('SIGKILL'), 120000); h.stdout.on('data', d => { so += d; }); h.stderr.on('data', d => { se += d; }); h.on('close', c => { clearTimeout(k); ok({ status: c, stdout: so, stderr: se }); });
});
fs.mkdirSync('/tmp/t/out', { recursive: true }); fs.copyFileSync(path.join(RAIZ, 'tests/e2e/fixtures/iniciativas-sinteticas.json'), '/tmp/t/out/iniciativas-sinteticas.json');   // algunas pruebas leen el archivo de ejemplo de esa ruta
let fallas = 0; const R = [];
try {
  await esperar();
  const [grupo, grupos] = (process.env.GRUPO ?? '1/1').split('/').map(Number);   // GRUPO=2/4: la CI reparte las pruebas en paralelo
  for (const t of (process.env.SOLO ? process.env.SOLO.split(',') : PRUEBAS.filter((_, i) => i % grupos === grupo - 1))) {
    await fetch(BASE + '/__pruebas/reiniciar');   // cada prueba parte de la base inicial
    const t0 = Date.now(), r = await correr(t);
    const ult = (r.stdout || '').trim().split('\n').pop().slice(0, 100), mal = r.status !== 0 || /FALLA/.test(r.stdout || '');
    R.push({ t, mal, seg: (Date.now() - t0) / 1000, msg: ult + ' ' + (r.stderr || '').split('\n')[0] });
    if (mal) { fallas++; if (process.env.GITHUB_ACTIONS) console.log('::error title=e2e ' + t + '::' + ((r.stderr || '') + ' | ' + (r.stdout || '').slice(-600)).replace(/[\r\n]+/g, ' ').slice(0, 900)); }
    console.log((mal ? 'FALLA ' : 'OK    ') + t + (mal ? '  ' + ult + ' ' + (r.stderr || '').split('\n')[0] : ''));
  }
  const esc = x => String(x).replace(/[<>&"]/g, c => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' }[c]));
  fs.mkdirSync(path.join(RAIZ, 'test-results'), { recursive: true });
  fs.writeFileSync(path.join(RAIZ, 'test-results', 'e2e-junit.xml'), `<?xml version="1.0" encoding="UTF-8"?>\n<testsuite name="e2e" tests="${R.length}" failures="${fallas}">\n${R.map(x => `  <testcase classname="e2e" name="${esc(x.t)}" time="${x.seg.toFixed(1)}">${x.mal ? `<failure message="${esc(x.msg)}"/>` : ''}</testcase>`).join('\n')}\n</testsuite>\n`);
  // `ultimoInforme` lo escribe solo el servidor y queda fuera del catálogo a propósito: un cliente que lo envíe se rechaza
  // Guardia: todo campo que la SPA escribe debe estar en el catálogo del servidor (api/test/contrato/campos_permitidos.json)
  if (!process.env.SOLO) {
    const cat = JSON.parse(fs.readFileSync(path.join(RAIZ, 'api/test/contrato/campos_permitidos.json'), 'utf8')), vistas = await (await fetch(BASE + '/__claves')).json(), falta = [];
    for (const [l, ks] of Object.entries(vistas)) for (const k of Object.keys(ks)) if (k !== 'undefined' && k !== 'null' && k !== 'ultimoInforme' && !(cat[l] || []).includes(k)) falta.push(l + '.' + k);
    if (falta.length) { fallas++; console.log('FALLA campos-contract  campos fuera del catálogo del servidor: ' + falta.join(', ')); } else console.log('OK    campos-contract');
  }
} finally { srv.kill('SIGTERM'); }
console.log(fallas ? 'FALLAS: ' + fallas : 'Suite completa OK');
process.exit(fallas ? 1 : 0);
