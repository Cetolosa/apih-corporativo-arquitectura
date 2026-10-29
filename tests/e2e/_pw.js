// Resuelve Playwright (devDependency del repo o instalación global del entorno) y entrega a cada contexto una sesión de desarrollo.
// Con APIH_BACKEND_URL (lo define tools/correr-e2e.mjs) cada contexto nace con el token de APIH_USUARIO: la SPA habla con la API real
// del mismo origen (almacén en memoria + acceso 'dev'), así que las reglas las decide el servidor, no el navegador.
let pw; try { pw = require('playwright'); } catch (e) { pw = require('/opt/npm-tools/node_modules/playwright'); }
const fs = require('fs');
const exe = process.env.CHROMIUM || (fs.existsSync('/opt/pw-browsers/chromium') ? '/opt/pw-browsers/chromium' : undefined);
const URL_BACKEND = process.env.APIH_BACKEND_URL, USUARIO = process.env.APIH_USUARIO || 'tolosa-christian@aramark.cl';
async function conSesion(ctx, email) {
  const s = await (await fetch(URL_BACKEND + '/__pruebas/sesion?email=' + encodeURIComponent(email || USUARIO))).json();
  await ctx.addCookies([{ name: 'apih_dev', value: encodeURIComponent(s.token), url: URL_BACKEND }]);   // el servidor local arma apih-config.js con este token
  return ctx;
}
const chromium = !URL_BACKEND ? pw.chromium : Object.assign(Object.create(pw.chromium), {
  async launch(o) {
    const b = await pw.chromium.launch(o), nuevoCtx = b.newContext.bind(b);
    b.newContext = async opts => { const c = await nuevoCtx(opts); await conSesion(c); c.conSesion = conSesion.bind(null, c); return c; };
    b.newPage = async opts => (await b.newContext(opts)).newPage();
    return b;
  }
});
module.exports = { chromium, launchOpts: exe ? { executablePath: exe, args: ['--no-sandbox'] } : { args: ['--no-sandbox'] }, conSesion, URL_BACKEND };
