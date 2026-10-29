/* V2 · esquema formal (JSON Schema) por comando: una sola definición para validar y publicar en OpenAPI */
process.env.LOG_LEVEL = 'silent';
import { describe, it, expect, beforeAll } from 'vitest';
import { crearApp } from '../src/http/app.js';
import { VerificadorDev } from '../src/http/auth.js';
import { Servicio } from '../src/servicio.js';
import { MemoriaBackend } from '../src/store/memoria.js';
import { COMANDOS } from '../src/commands/index.js';
import { COMANDO_ARGS, ARGUMENTOS, esquemaDe } from '../src/http/esquemas.js';
import { openapi } from '../src/http/openapi.js';
import type { Config } from '../src/http/config.js';

const config: Config = { puerto: 0, entorno: 'dev', auth: 'dev', entra: { tenantId: '', audiencia: '' }, grupos: { admin: 'G-ADM', editor: 'G-ED', lector: 'G-LEC' }, origenes: [], frontDoorId: '', almacen: 'memoria' };
let app: Awaited<ReturnType<typeof crearApp>>;
const cmd = (nombre: string, payload: any) => app.inject({ method: 'POST', url: '/api/v1/comandos/' + nombre, headers: { authorization: 'Bearer dev:ana@aramark.cl:G-ADM', 'content-type': 'application/json' }, payload: JSON.stringify(payload) });

beforeAll(async () => {
  app = await crearApp({ servicio: new Servicio(new MemoriaBackend()), verificador: new VerificadorDev(), config });
  await cmd('apih_contexto', {});
});

describe('V2 · esquema por comando', () => {
  it('cada comando tiene esquema y cada esquema corresponde a un comando', () => {
    expect(Object.keys(COMANDO_ARGS).sort()).toEqual(Object.keys(COMANDOS).sort());
    for (const [n, [perm, req]] of Object.entries(COMANDO_ARGS)) {
      for (const k of [...perm, ...req]) expect(ARGUMENTOS[k], `${n}.${k}`).toBeDefined();
      for (const k of req) expect(perm, `${n}: ${k} obligatorio y no permitido`).toContain(k);
    }
  });

  it('OpenAPI publica el mismo esquema', () => {
    const doc: any = typeof openapi === 'function' ? (openapi as any)() : openapi;
    const s = doc.paths['/api/v1/comandos/apih_guardar_hito'].post.requestBody.content['application/json'].schema;
    expect(s).toEqual(esquemaDe('apih_guardar_hito'));
    expect(s.additionalProperties).toBe(false);
  });

  it('rechaza argumentos desconocidos con 400 y el nombre del argumento', async () => {
    const r = await cmd('apih_guardar_hito', { p_datos: {}, p_inventado: 1 });
    expect(r.statusCode).toBe(400); expect(r.body).toMatch(/p_inventado/);
  });

  it('rechaza tipos incorrectos y argumentos obligatorios ausentes', async () => {
    expect((await cmd('apih_guardar_hito', { p_datos: 'texto' })).statusCode).toBe(400);
    expect((await cmd('apih_nota_visto', { p_ids: [1, 2] })).statusCode).toBe(400);
    expect((await cmd('apih_eliminar', { p_id: 'HIT-1' })).statusCode).toBe(400);
    expect((await cmd('apih_reabrir', { p_id: 'x'.repeat(65) })).statusCode).toBe(400);
    expect((await cmd('apih_contexto', [])).statusCode).toBe(400);
  });

  it('deja pasar argumentos válidos al comando (las reglas de negocio siguen en el comando)', async () => {
    expect((await cmd('apih_defaults', {})).statusCode).toBe(200);
    const r = await cmd('apih_guardar_hito', { p_id: null, p_datos: { nombre: 'H' } });
    expect(r.statusCode).toBe(400); expect(r.body).not.toMatch(/argumento/);   // falla por regla (iniciativa), no por esquema
  });
});
