#!/usr/bin/env node
/* Ejecutor de migraciones de Azure SQL. Aplica en orden db/azure-sql/migraciones/V###__*.sql, registra su huella y rechaza cambiar una migración ya aplicada.
   Uso:  node tools/migrar.mjs --servidor X.database.windows.net --base apih [--usuario U --clave C] [--var IDENTIDAD_API=nombre --var GRUPO_BI=grupo] [--seco]
   Sin --usuario usa la identidad de Entra de quien ejecuta (az login / identidad administrada del pipeline). */
import { readFileSync, readdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const cargarSql = () => require(path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../api/node_modules/mssql'));   // solo se necesita para conectarse (no con --seco)

const a = process.argv.slice(2), arg = (k, d) => { const i = a.indexOf('--' + k); return i >= 0 ? a[i + 1] : d; };
const vars = {}; a.forEach((x, i) => { if (x === '--var') { const [k, ...v] = a[i + 1].split('='); vars[k] = v.join('='); } });
const seco = a.includes('--seco');
const dir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../db/azure-sql/migraciones');
const archivos = readdirSync(dir).filter(f => /^V\d+__.+\.sql$/.test(f)).sort();
const sust = t => t.replace(/\$\(([A-Z_]+)\)/g, (_, k) => { if (!(k in vars)) { if (k === 'GRUPO_BI') return ''; throw new Error(`Falta --var ${k}`); } return vars[k]; });
const huella = t => createHash('sha256').update(t.replace(/\r\n/g, '\n')).digest('hex');

if (seco) { for (const f of archivos) console.log(f, huella(readFileSync(path.join(dir, f), 'utf8')).slice(0, 12)); process.exit(0); }
const sql = cargarSql();
const cfg = { server: arg('servidor'), database: arg('base'), options: { encrypt: true }, requestTimeout: 300000,
  ...(arg('usuario') ? { user: arg('usuario'), password: arg('clave') } : { authentication: { type: 'azure-active-directory-default' } }) };
const pool = await new sql.ConnectionPool(cfg).connect();
await pool.request().query(`IF OBJECT_ID('dbo.__apih_migraciones') IS NULL CREATE TABLE dbo.__apih_migraciones (version nvarchar(200) PRIMARY KEY, huella char(64) NOT NULL, aplicada datetime2 NOT NULL DEFAULT SYSUTCDATETIME())`);
const hechas = new Map((await pool.request().query('SELECT version, huella FROM dbo.__apih_migraciones')).recordset.map(r => [r.version, r.huella]));
let n = 0;
for (const f of archivos) {
  const t = readFileSync(path.join(dir, f), 'utf8'), h = huella(t);
  if (hechas.has(f)) { if (hechas.get(f) !== h) { console.error(`✗ ${f} ya estaba aplicada y cambió. Crea una migración nueva en vez de editarla.`); process.exit(1); } continue; }
  const lotes = sust(t).split(/^\s*GO\s*$/mi).map(s => s.trim()).filter(Boolean);
  const tx = new sql.Transaction(pool); await tx.begin();
  try { for (const l of lotes) await new sql.Request(tx).batch(l); await new sql.Request(tx).input('v', f).input('h', h).query('INSERT INTO dbo.__apih_migraciones(version, huella) VALUES (@v, @h)'); await tx.commit(); }
  catch (e) { await tx.rollback().catch(() => {}); console.error(`✗ ${f}: ${e.message}`); process.exit(1); }
  console.log('✓', f); n++;
}
console.log(n ? `${n} migración(es) aplicada(s)` : 'La base ya está al día');
await pool.close();
