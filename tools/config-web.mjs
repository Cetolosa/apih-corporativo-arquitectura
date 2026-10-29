#!/usr/bin/env node
// Arma la SPA lista para publicar: copia web/ a la carpeta de salida, genera apih-config.js con los valores del entorno
// y agrega el origen de la API a la directiva connect-src de la CSP de index.html (la CSP no admite comodines hacia terceros).
// Variables: APIH_TENANT_ID, APIH_SPA_CLIENT_ID, APIH_API_SCOPE, APIH_API_URL (salidas de Terraform: entra_tenant_id, entra_spa_client_id, entra_api_scope, api_url).
// Uso: node tools/config-web.mjs [--salida dist/web]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const RAIZ = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i > 0 ? process.argv[i + 1] : d; };
const salida = path.resolve(RAIZ, arg('salida', 'dist/web'));
const req = k => { const v = process.env[k]; if (!v) { console.error('Falta la variable ' + k); process.exit(2); } return v; };
const tenant = req('APIH_TENANT_ID'), cliente = req('APIH_SPA_CLIENT_ID'), scope = req('APIH_API_SCOPE'), api = req('APIH_API_URL').replace(/\/+$/, '');
if (!/^[0-9a-f-]{36}$/i.test(tenant) || !/^[0-9a-f-]{36}$/i.test(cliente)) { console.error('APIH_TENANT_ID y APIH_SPA_CLIENT_ID deben ser GUID'); process.exit(2); }
if (!/^https:\/\/[^/]+$/.test(api)) { console.error('APIH_API_URL debe ser un origen https (sin ruta)'); process.exit(2); }
if (!/^api:\/\/[0-9a-f-]{36}\/[\w.]+$/i.test(scope)) { console.error('APIH_API_SCOPE debe tener la forma api://<client id>/<scope>'); process.exit(2); }

fs.rmSync(salida, { recursive: true, force: true });
fs.cpSync(path.join(RAIZ, 'web'), salida, { recursive: true, filter: s => !/[\\/]teams$/.test(s) });   // la carpeta teams/ es del paquete de Teams, no del sitio
const v = (fs.readFileSync(path.join(RAIZ, 'web/apih-config.js'), 'utf8').match(/v:\s*'([^']+)'/) || [])[1] || 'C1.0';
fs.writeFileSync(path.join(salida, 'apih-config.js'), `/* Generado en el despliegue (tools/config-web.mjs). Sin secretos: tenant y client id de una SPA son públicos. */
window.APIH_OVERRIDE = {
  auth: { provider: 'entra', tenantId: ${JSON.stringify(tenant)}, clientId: ${JSON.stringify(cliente)}, scope: ${JSON.stringify(scope)} },
  api: { url: ${JSON.stringify(api)} }
};
window.APIH_BUILD = { v: ${JSON.stringify(v)}, b: ${JSON.stringify(new Date().toISOString().slice(0, 10))}, c: ${JSON.stringify((process.env.GITHUB_SHA || '').slice(0, 7))} };
`);
for (const f of ['index.html', 'auth-start.html', 'auth-end.html']) {
  const p = path.join(salida, f); let h = fs.readFileSync(p, 'utf8');
  h = h.replace(/connect-src 'self' https:\/\/login\.microsoftonline\.com/, m => `${m} ${api}`);
  fs.writeFileSync(p, h);
}
console.log(`SPA lista en ${path.relative(RAIZ, salida)} · API ${api} · tenant ${tenant}`);
