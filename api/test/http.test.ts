process.env.LOG_LEVEL = 'silent';
import { describe, it, expect, beforeAll } from 'vitest';
import { crearApp } from '../src/http/app.js';
import { VerificadorDev } from '../src/http/auth.js';
import { Servicio } from '../src/store/../servicio.js';
import { MemoriaBackend } from '../src/store/memoria.js';
import type { Config } from '../src/http/config.js';

const config: Config = { puerto: 0, entorno: 'dev', auth: 'dev', entra: { tenantId: '', audiencia: '' }, grupos: { admin: 'G-ADM', editor: 'G-ED', lector: 'G-LEC' }, origenes: [], frontDoorId: '', almacen: 'memoria' };
const h = (u: string, g: string) => ({ authorization: `Bearer dev:${u}:${g}` });
let app: Awaited<ReturnType<typeof crearApp>>;

beforeAll(async () => {
  app = await crearApp({ servicio: new Servicio(new MemoriaBackend()), verificador: new VerificadorDev(), config });
});

describe('API HTTP', () => {
  it('salud sin token; todo lo demás exige token de Entra', async () => {
    expect((await app.inject('/salud')).statusCode).toBe(200);
    expect((await app.inject('/api/v1/stamp')).statusCode).toBe(401);
  });
  it('quien no pertenece a ningún grupo no entra', async () => {
    const r = await app.inject({ url: '/api/v1/stamp', headers: h('nadie@aramark.cl', '') });
    expect(r.statusCode).toBe(403);
  });
  it('el rol sale del grupo de Entra y se crea el perfil la primera vez', async () => {
    const r = await app.inject({ method: 'POST', url: '/api/v1/comandos/apih_contexto', headers: h('ana@aramark.cl', 'G-ADM'), payload: {} });
    expect(r.statusCode).toBe(200);
    expect(r.json()).toMatchObject({ email: 'ana@aramark.cl', rol: 'admin', esAdmin: true });
    const l = await app.inject({ method: 'POST', url: '/api/v1/comandos/apih_contexto', headers: h('luis@aramark.cl', 'G-LEC'), payload: {} });
    expect(l.json()).toMatchObject({ rol: 'lector', soloLectura: true });
  });
  it('un lector no escribe (403) y un administrador sí', async () => {
    const datos = { titulo: 'Proyecto de prueba', lider: 'Ana', area: 'TI', presupuesto: 1000, motivoAlta: 'Prueba de integración' };
    const no = await app.inject({ method: 'POST', url: '/api/v1/comandos/apih_guardar_iniciativa', headers: h('luis@aramark.cl', 'G-LEC'), payload: { p_tipo: 'Proyecto', p_datos: datos } });
    expect(no.statusCode).toBe(403);
    const si = await app.inject({ method: 'POST', url: '/api/v1/comandos/apih_guardar_iniciativa', headers: h('ana@aramark.cl', 'G-ADM'), payload: { p_tipo: 'Proyecto', p_datos: datos } });
    expect(si.statusCode, si.body).toBe(200);
    const id = si.json().id;
    const lista = await app.inject({ url: '/api/v1/registros?lista=APIH_Proyectos', headers: h('ana@aramark.cl', 'G-ADM') });
    expect(lista.json().map((x: any) => x.id)).toContain(id);
    // los montos solo los ve quien corresponde
    const ed = await app.inject({ method: 'POST', url: '/api/v1/comandos/apih_contexto', headers: h('edu@aramark.cl', 'G-ED'), payload: {} });
    expect(ed.json().veMontos).toBe(false);
  });
  it('los comandos de cálculo responden y la OpenAPI lista los comandos', async () => {
    const c = await app.inject({ method: 'POST', url: '/api/v1/comandos/apih_calculos', headers: h('ana@aramark.cl', 'G-ADM'), payload: {} });
    expect(c.statusCode, c.body).toBe(200);
    expect(c.json()).toHaveProperty('hallazgos');
    const cl = await app.inject({ method: 'POST', url: '/api/v1/comandos/apih_cielo', headers: h('ana@aramark.cl', 'G-ADM'), payload: {} });
    expect(cl.statusCode, cl.body).toBe(200);
    const oa = (await app.inject('/api/v1/openapi.json')).json();
    expect(Object.keys(oa.paths)).toContain('/api/v1/comandos/apih_calculos');
  });
  it('errores de negocio llevan el campo y el estado correctos', async () => {
    const r = await app.inject({ method: 'POST', url: '/api/v1/comandos/apih_guardar_iniciativa', headers: h('ana@aramark.cl', 'G-ADM'), payload: { p_tipo: 'Proyecto', p_datos: { titulo: '' } } });
    expect(r.statusCode).toBe(400);
    expect(r.json().message).toMatch(/^APIH: /);
    const nf = await app.inject({ method: 'POST', url: '/api/v1/comandos/apih_no_existe', headers: h('ana@aramark.cl', 'G-ADM'), payload: {} });
    expect(nf.statusCode).toBe(404);
  });
});
