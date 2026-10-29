/* Servidor local de APIH: SPA + API en el mismo origen, con almacén en memoria y acceso de desarrollo (sin Entra).
   Uso:  api/node_modules/.bin/tsx tools/servir-local.mts            (PORT=8765 por defecto)
   - Sirve web/ (en /demo/index.html agrega el puente de pruebas, que publica los módulos ES en window).
   - /apih-config.js se genera al vuelo: acceso 'dev' con el token de la cookie apih_dev (o administrador por defecto).
   - /__pruebas/* (reiniciar, sesion, sql) existen SOLO con APIH_PRUEBAS=1. Nunca forman parte del despliegue. */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { crearApp } from '../api/src/http/app.js';
import { Servicio } from '../api/src/servicio.js';
import { MemoriaBackend } from '../api/src/store/memoria.js';
import { VerificadorDev, SincronizadorPerfiles } from '../api/src/http/auth.js';
import { guardarLote, borrarLote } from '../api/src/domain/registros.js';
import type { Config } from '../api/src/http/config.js';
import type { Perfil } from '../api/src/store/types.js';

const RAIZ = path.join(path.dirname(fileURLToPath(import.meta.url)), '..'), WEB = path.join(RAIZ, 'web');
const PUERTO = Number(process.env.PORT ?? 8765), PRUEBAS = process.env.APIH_PRUEBAS === '1';
const GRUPOS = { admin: 'G-ADMIN', editor: 'G-EDITOR', lector: 'G-LECTOR' };
const ADMIN = 'tolosa-christian@aramark.cl', EDITOR = 'cetolosa@gmail.com';

const perfil = (p: Partial<Perfil> & { email: string }): Perfil => ({ nombre: p.email.split('@')[0], rol: 'editor', app_rol: 'Colaborador', areas: [], ve_todo: false, ve_montos: false, gobierna: false, activo: true, cargo: '', capacidad: null, proyectos: [], ...p } as Perfil);
const catalogo = JSON.parse(fs.readFileSync(path.join(RAIZ, 'api/test/contrato/campos_permitidos.json'), 'utf8'));

const backend = new MemoriaBackend();
function sembrar(): void {
  backend.rows.clear(); backend.perfiles.clear(); backend.sesiones.clear(); backend.auditoria.length = 0;
  backend.meta.campos = JSON.parse(JSON.stringify(catalogo)); backend.meta.dominios = ['aramark.cl'];
  for (const p of [
    perfil({ email: ADMIN, nombre: 'Christian Tolosa (prueba)', rol: 'admin', app_rol: 'Administra', ve_todo: true, ve_montos: true, gobierna: true }),
    perfil({ email: EDITOR, nombre: 'Editor de prueba', rol: 'editor', app_rol: 'Colaborador', areas: ['Área de prueba'] }),
  ]) backend.perfiles.set(p.email, p);
}
sembrar();

const cfg: Config = { puerto: PUERTO, entorno: 'dev', auth: 'dev', entra: { tenantId: '', audiencia: '' }, grupos: GRUPOS, frontDoorId: '', origenes: [], almacen: 'memoria' };
const servicio = new Servicio(backend), sinc = new SincronizadorPerfiles(servicio, GRUPOS);
const app = await crearApp({ servicio, verificador: new VerificadorDev(), config: cfg, sincronizador: sinc });

const grupoDe = (email: string) => { const p = backend.perfiles.get(email.toLowerCase()); return p?.rol === 'admin' ? GRUPOS.admin : p?.rol === 'lector' ? GRUPOS.lector : GRUPOS.editor; };
const TIPOS: Record<string, string> = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.css': 'text/css' };

function puente(): string {
  const mods = fs.readdirSync(path.join(WEB, 'js')).filter(f => /^\d\d.*\.js$/.test(f) && f !== '00-registro.js' && !/^08[a-f]\d?-/.test(f)).sort();
  return `import { ENLACES } from './js/00-registro.js';\n${mods.map((f, i) => `import * as m${i} from './js/${f}';`).join('\n')}
for (const ns of [${mods.map((_, i) => 'm' + i).join(', ')}]) for (const k of Object.keys(ns)) {
  try { Object.defineProperty(window, k, { configurable: true, get: () => ns[k], set: v => { if (!(k in ENLACES)) throw new Error('sin accesor de escritura para ' + k); ENLACES[k] = v; } }); } catch (e) { }
}
window.sembrarSt = async () => {   // solo pruebas: envía a /__pruebas/sembrar lo que el test agregó o cambió en St
  const D = window.DataService, items = [], borrar = [], now = D.snapshot(window.St);
  for (const ent of Object.keys(window.ESQUEMA)) { const S = window.ESQUEMA[ent], lista = window.APIH_CONFIG[S.cfg], a = now[ent], b = D.snap[ent], objs = new Map(((window.St[S.coll]) || []).filter(S.filter || (() => true)).map(o => [o.id, o]));
    for (const [id, sig] of a) if (b.get(id) !== sig) items.push({ lista, id, datos: 'p1.' + JSON.stringify(objs.get(id)) });
    const del = [...b.keys()].filter(id => !a.has(id)); if (del.length) borrar.push({ lista, ids: del }); }
  const r = await fetch('/__pruebas/sembrar', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ items, borrar }) });
  const j = await r.json(); const mal = (j.lote || []).filter(x => !x.ok); if (mal.length) throw new Error('siembra: ' + JSON.stringify(mal[0]));
  await D.flush(); await D.refresh(false, true);
};
window.__puenteListo = true;
${process.env.CAPTURA_CLAVES ? `
const enviar = () => { try { const out = {}; for (const ent of Object.keys(window.ESQUEMA)) { const S = window.ESQUEMA[ent], lista = window.APIH_CONFIG[S.cfg], ks = out[lista] = out[lista] || {}; const add = o => Object.keys(o || {}).forEach(k => ks[k] = 1);
  add(S.tpl()); S.cols.forEach(c => ks[c.k] = 1); ((window.St && window.St[S.coll]) || []).filter(S.filter || (() => true)).forEach(add); } navigator.sendBeacon('/__claves', JSON.stringify(out)); } catch (e) { } };
setInterval(enviar, 250); addEventListener('pagehide', enviar);` : ''}`;
}
const CLAVES: Record<string, Record<string, number>> = {};

const configDev = async (rq: any, rep: any) => {
  const m = /(?:^|;\s*)apih_dev=([^;]+)/.exec(String(rq.headers.cookie ?? ''));
  const token = m ? decodeURIComponent(m[1]) : `dev:${ADMIN}:${GRUPOS.admin}`;
  rep.header('Content-Type', 'text/javascript').header('Cache-Control', 'no-store');
  return `window.APIH_OVERRIDE = { auth: { provider: 'dev', devToken: ${JSON.stringify(token)} }, api: { url: '' } };\nwindow.APIH_BUILD = { v: 'local', b: '', c: '' };\n`;
};
app.get('/apih-config.js', configDev); app.get('/demo/apih-config.js', configDev);
if (PRUEBAS) {
  app.get('/__pruebas/reiniciar', async () => { sembrar(); sinc.olvidar(); return { ok: true }; });
  app.get('/__pruebas/sesion', async (rq) => { const e = String((rq.query as any).email ?? ADMIN).toLowerCase(); return { email: e, token: `dev:${e}:${grupoDe(e)}` }; });
  /* Siembra de datos para las pruebas e2e: escribe filas directamente (como servicio), sin pasar por la API pública, que prohíbe la escritura genérica de dominio. */
  app.post('/__pruebas/sembrar', async (rq) => {
    const b = (rq.body ?? {}) as any;
    return servicio.ejecutar({ email: ADMIN, service: true }, true, async ctx => ({
      lote: b.items?.length ? await guardarLote(ctx, b.items) : [],
      borrar: await Promise.all((b.borrar ?? []).map((x: any) => borrarLote(ctx, x.lista, x.ids))),
    }));
  });
  app.post('/__claves', async (rq, rep) => { for (const [l, ks] of Object.entries(rq.body as any ?? {})) Object.assign(CLAVES[l] ??= {}, ks); rep.code(204); return ''; });
  app.get('/__claves', async () => CLAVES);
}
app.removeContentTypeParser('text/plain'); app.addContentTypeParser('text/plain', { parseAs: 'string' }, (_r, b, done) => { try { done(null, JSON.parse(String(b || '{}'))); } catch { done(null, {}); } });

app.setNotFoundHandler(async (rq, rep) => {
  if (rq.method !== 'GET') return rep.code(404).send({ message: 'no existe' });
  const u = decodeURIComponent(rq.url.split('?')[0]);
  if (u === '/demo/puente-pruebas.js' || u === '/puente-pruebas.js') return rep.header('Content-Type', 'text/javascript').send(puente());
  if (u === '/demo/index.html') return rep.header('Content-Type', TIPOS['.html']).send(fs.readFileSync(path.join(WEB, 'index.html'), 'utf8').replace('</body>', '<script type="module" src="puente-pruebas.js"></script>\n</body>'));
  if (PRUEBAS && u.startsWith('/out/')) { const f = path.join(RAIZ, 'tests/e2e/fixtures', path.basename(u)); if (fs.existsSync(f)) return rep.header('Content-Type', TIPOS[path.extname(f)] ?? 'application/octet-stream').send(fs.readFileSync(f)); }
  const rel = (u === '/' ? '/index.html' : u).replace(/^\/demo\//, '/');
  const f = path.normalize(path.join(WEB, rel));
  if (!f.startsWith(WEB + path.sep) || !fs.existsSync(f) || !fs.statSync(f).isFile()) return rep.code(404).send({ message: 'no existe' });
  return rep.header('Content-Type', TIPOS[path.extname(f)] ?? 'application/octet-stream').send(fs.readFileSync(f));
});
await app.listen({ port: PUERTO, host: '127.0.0.1' });
console.log(`APIH local en http://localhost:${PUERTO}/  (demo con puente: /demo/index.html)${PRUEBAS ? ' · rutas de pruebas activas' : ''}`);
