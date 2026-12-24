/* Los movimientos de una iniciativa solo se entregan a quien puede verla; el catálogo de las pruebas es el de las migraciones */
process.env.LOG_LEVEL = 'silent';
import { describe, it, expect, beforeAll } from 'vitest';
import fs from 'node:fs';
import { crearApp } from '../src/http/app.js';
import { VerificadorDev } from '../src/http/auth.js';
import { Servicio } from '../src/servicio.js';
import { MemoriaBackend } from '../src/store/memoria.js';
import type { Config } from '../src/http/config.js';

const config: Config = { puerto: 0, entorno: 'dev', auth: 'dev', entra: { tenantId: '', audiencia: '' }, grupos: { admin: 'G-ADM', editor: 'G-ED', lector: 'G-LEC' }, origenes: [], frontDoorId: '', almacen: 'memoria' };
const ADM = ['ana@aramark.cl', 'G-ADM'], LEC = ['leo@aramark.cl', 'G-LEC'];
const json = () => JSON.parse(fs.readFileSync(new URL('./contrato/campos_permitidos.json', import.meta.url), 'utf8')) as Record<string, string[]>;
let app: Awaited<ReturnType<typeof crearApp>>;
let ini: string;
const cmd = (u: string[], nombre: string, payload: object) => app.inject({ method: 'POST', url: '/api/v1/comandos/' + nombre, headers: { authorization: `Bearer dev:${u[0]}:${u[1]}` }, payload });

beforeAll(async () => {
  const backend = new MemoriaBackend();
  backend.meta.campos = json();
  app = await crearApp({ servicio: new Servicio(backend), verificador: new VerificadorDev(), config });
  for (const u of [ADM, LEC]) await cmd(u, 'apih_contexto', {});
  await cmd(ADM, 'apih_guardar_usuario', { p_email: LEC[0], p_datos: { appRol: 'Invitado', areas: ['TI'] } });
  ini = (await cmd(ADM, 'apih_guardar_iniciativa', { p_tipo: 'Proyecto', p_datos: { titulo: 'De otra área', lider: 'Ana', area: 'Finanzas', motivoAlta: 'p', inPres: true } })).json().id;
});

describe('apih_etapas', () => {
  it('responde «no existe» a quien no ve la iniciativa', async () => {
    const r = await cmd(LEC, 'apih_etapas', { p_id: ini });
    expect(r.statusCode).toBeGreaterThanOrEqual(400);
    expect(r.json().message).toMatch(/no existe/);
  });
  it('sigue entregando los movimientos a quien la ve', async () => {
    const r = await cmd(ADM, 'apih_etapas', { p_id: ini });
    expect(r.statusCode).toBe(200);
    expect(r.json().length).toBeGreaterThan(0);
  });
});

describe('catálogo de campos', () => {
  it('cada campo del catálogo de pruebas lo siembra alguna migración', () => {
    const dir = new URL('../../db/azure-sql/migraciones/', import.meta.url);
    const sql = fs.readdirSync(dir).map(f => fs.readFileSync(new URL(f, dir), 'utf8')).join('\n');
    const sembrados = new Set([...sql.matchAll(/\(N?'(APIH_[A-Za-z]+)',\s*N?'([^']+)'\)/g)].map(m => m[1] + '.' + m[2]));
    const faltan = Object.entries(json()).flatMap(([l, ks]) => ks.map(k => l + '.' + k)).filter(x => !sembrados.has(x));
    expect(faltan).toEqual([]);
  });
});
