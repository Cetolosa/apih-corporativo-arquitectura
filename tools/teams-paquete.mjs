#!/usr/bin/env node
// Genera el paquete de la app de Teams (apih-teams.zip): manifiesto con los valores del entorno + íconos.
// Variables: TEAMS_APP_ID (GUID nuevo para la app de Teams), APIH_SPA_URL, APIH_API_URL.
// El acceso dentro de Teams usa la ventana de autenticación de Teams (auth-start.html / auth-end.html), por eso el manifiesto no declara SSO silencioso.
// Uso: node tools/teams-paquete.mjs [--salida dist/apih-teams.zip]
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
const RAIZ = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const i = process.argv.indexOf('--salida'), salida = path.resolve(RAIZ, i > 0 ? process.argv[i + 1] : 'dist/apih-teams.zip');
const req = k => { const v = process.env[k]; if (!v) { console.error('Falta la variable ' + k); process.exit(2); } return v; };
const host = u => new URL(u).host;
const val = { TEAMS_APP_ID: req('TEAMS_APP_ID'), SPA_HOST: host(req('APIH_SPA_URL')), API_HOST: host(req('APIH_API_URL')) };
const manifiesto = fs.readFileSync(path.join(RAIZ, 'web/teams/manifest.plantilla.json'), 'utf8').replace(/\{\{(\w+)\}\}/g, (_, k) => val[k] ?? (() => { throw new Error('plantilla: falta ' + k); })());
JSON.parse(manifiesto);
// ZIP mínimo (sin compresión) para no depender de herramientas externas
const archivos = [['manifest.json', Buffer.from(manifiesto)], ['color.png', fs.readFileSync(path.join(RAIZ, 'web/teams/color.png'))], ['outline.png', fs.readFileSync(path.join(RAIZ, 'web/teams/outline.png'))]];
const partes = [], central = []; let off = 0;
for (const [nombre, datos] of archivos) {
  const n = Buffer.from(nombre), crc = zlib.crc32(datos), h = Buffer.alloc(30);
  h.writeUInt32LE(0x04034b50, 0); h.writeUInt16LE(20, 4); h.writeUInt16LE(0, 6); h.writeUInt16LE(0, 8); h.writeUInt16LE(0, 10); h.writeUInt16LE(0x21, 12); h.writeUInt32LE(crc, 14); h.writeUInt32LE(datos.length, 18); h.writeUInt32LE(datos.length, 22); h.writeUInt16LE(n.length, 26); h.writeUInt16LE(0, 28);
  partes.push(h, n, datos);
  const c = Buffer.alloc(46); c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(20, 4); c.writeUInt16LE(20, 6); c.writeUInt16LE(0, 8); c.writeUInt16LE(0, 10); c.writeUInt16LE(0, 12); c.writeUInt16LE(0x21, 14); c.writeUInt32LE(crc, 16); c.writeUInt32LE(datos.length, 20); c.writeUInt32LE(datos.length, 24); c.writeUInt16LE(n.length, 28); c.writeUInt32LE(off, 42);
  central.push(c, n); off += 30 + n.length + datos.length;
}
const cd = Buffer.concat(central), fin = Buffer.alloc(22); fin.writeUInt32LE(0x06054b50, 0); fin.writeUInt16LE(archivos.length, 8); fin.writeUInt16LE(archivos.length, 10); fin.writeUInt32LE(cd.length, 12); fin.writeUInt32LE(off, 16);
fs.mkdirSync(path.dirname(salida), { recursive: true });
fs.writeFileSync(salida, Buffer.concat([...partes, cd, fin]));
console.log('Paquete de Teams: ' + path.relative(RAIZ, salida));
