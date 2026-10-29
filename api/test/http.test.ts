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

  describe('una sola vía de escritura: los comandos del servidor', () => {
    const ADM = h('ana@aramark.cl', 'G-ADM'), LEC = h('luis@aramark.cl', 'G-LEC');
    const cmd = (n: string, hd: any, payload: any) => app.inject({ method: 'POST', url: '/api/v1/comandos/' + n, headers: hd, payload });
    let id = '';
    it('la escritura genérica de listas de dominio se rechaza (403); los comandos sí escriben', async () => {
      const c = await cmd('apih_guardar_iniciativa', ADM, { p_tipo: 'Proyecto', p_datos: { titulo: 'Proyecto de prueba', lider: 'Ana', area: 'TI', presupuesto: 1000, motivoAlta: 'Prueba' } });
      expect(c.statusCode, c.body).toBe(200); id = c.json().id;
      for (const lista of ['APIH_Proyectos', 'APIH_Propuestas', 'APIH_Hitos', 'APIH_Riesgos', 'APIH_Decisiones', 'APIH_Cambios', 'APIH_Compromisos', 'APIH_Comites', 'APIH_Documentos', 'APIH_Bitacora', 'APIH_Notas']) {
        const w = await app.inject({ method: 'POST', url: '/api/v1/registros/lote', headers: ADM, payload: { items: [{ lista, id: 'X-1', datos: 'p1.{"id":"X-1"}' }] } });
        expect(w.statusCode, lista).toBe(403);
        const b = await app.inject({ method: 'POST', url: '/api/v1/registros/borrar', headers: ADM, payload: { lista, ids: ['X-1'] } });
        expect(b.statusCode, lista).toBe(403);
      }
    });
    it('comentarios: el servidor pone autor, fecha y estado; el estado lo cambia solo quien gobierna', async () => {
      const n = await cmd('apih_nota_guardar', ADM, { p_id: null, p_datos: { ini: id, area: 'TI', texto: '  Revisar la fecha  ', autor: 'Otra Persona', correo: 'otra@x.cl', estado: 'Abordado' } });
      expect(n.statusCode, n.body).toBe(200);
      const fila = (await app.inject({ url: '/api/v1/registros?lista=APIH_Notas', headers: ADM })).json().find((r: any) => r.id === n.json().id);
      const d = JSON.parse(fila.datos.slice(3));
      expect(d).toMatchObject({ texto: 'Revisar la fecha', autor: expect.any(String), correo: 'ana@aramark.cl', estado: 'Abierto' });
      expect(d.autor).not.toBe('Otra Persona');
      expect((await cmd('apih_nota_estado', LEC, { p_id: n.json().id, p_estado: 'Abordado' })).statusCode).toBe(403);
      expect((await cmd('apih_nota_estado', ADM, { p_id: n.json().id, p_estado: 'Abordado' })).statusCode).toBe(200);
      expect((await cmd('apih_nota_guardar', ADM, { p_id: null, p_datos: { texto: '   ' } })).statusCode).toBe(400);
    });
    it('presentaciones: las reglas de inclusión las evalúa el servidor (umbral por defecto = umbral crítico)', async () => {
      const r = await cmd('apih_pres_evaluar', ADM, { p_items: [{ k: 'prj', id }] });
      expect(r.statusCode, r.body).toBe(200);
      expect(r.json().reglas).toMatchObject({ hitosDias: 30, riesgoMin: 15, soloEnCurso: true });
      expect(r.json().items['prj:' + id]).toMatchObject({ ok: expect.any(Boolean), why: expect.any(String) });
      const m = await cmd('apih_pres_marcar', ADM, { p_items: [{ k: 'prj', id, incluir: false }] });
      expect(m.json()).toMatchObject({ n: 1 });
      const fila = (await app.inject({ url: '/api/v1/registros?lista=APIH_Proyectos', headers: ADM })).json().find((x: any) => x.id === id);
      expect(JSON.parse(fila.datos.slice(3)).inPres).toBe(false);
      expect((await cmd('apih_pres_marcar', LEC, { p_items: [{ k: 'prj', id, incluir: true }] })).json()).toMatchObject({ n: 0, omitidos: 1 });
    });
  });
});

describe('endurecimiento de la API', () => {
  it('cada respuesta lleva id de correlación y los errores lo repiten', async () => {
    const r = await app.inject({ url: '/api/v1/stamp', headers: { 'x-request-id': 'prueba-correlacion-1' } });
    expect(r.headers['x-request-id']).toBe('prueba-correlacion-1');
    expect(r.json().id).toBe('prueba-correlacion-1');
    const s = await app.inject('/salud'); expect(String(s.headers['x-request-id'])).toMatch(/^[0-9a-f-]{36}$/);
    const mal = await app.inject({ url: '/salud', headers: { 'x-request-id': 'x\ny<script>' } }); expect(String(mal.headers['x-request-id'])).toMatch(/^[0-9a-f-]{36}$/);
  });
  it('ids y cuerpos mal formados responden 4xx, nunca 500', async () => {
    const hd = h('ana@aramark.cl', 'G-ADM');
    for (const url of ['/api/v1/registros/%E0%A4%A', '/api/v1/comandos/%', '/api/v1/comandos/%00']) {
      const r = await app.inject({ method: url.includes('comandos') ? 'POST' : 'GET', url, headers: hd, payload: url.includes('comandos') ? {} : undefined });
      expect(r.statusCode, url).toBeGreaterThanOrEqual(400); expect(r.statusCode, url).toBeLessThan(500);
    }
    const j = await app.inject({ method: 'POST', url: '/api/v1/registros/lote', headers: { ...hd, 'content-type': 'application/json' }, payload: '{no es json' });
    expect(j.statusCode).toBe(400);
    const b = await app.inject({ method: 'POST', url: '/api/v1/registros/borrar', headers: hd, payload: { lista: 'APIH_Config', ids: [null, {}, 7] } });
    expect(b.statusCode).toBeLessThan(500);
  });
  it('con Front Door configurado, el acceso directo a la API sin el encabezado es rechazado aunque traiga token válido', async () => {
    const protegida = await crearApp({ servicio: new Servicio(new MemoriaBackend()), verificador: new VerificadorDev(), config: { ...config, frontDoorId: 'fd-123' } });
    const hd = h('ana@aramark.cl', 'G-ADM');
    expect((await protegida.inject({ url: '/api/v1/stamp', headers: hd })).statusCode).toBe(403);
    expect((await protegida.inject({ url: '/api/v1/stamp', headers: { ...hd, 'x-azure-fdid': 'otro' } })).statusCode).toBe(403);
    expect((await protegida.inject({ url: '/api/v1/stamp', headers: { ...hd, 'x-azure-fdid': 'fd-123' } })).statusCode).toBe(200);
    expect((await protegida.inject('/salud')).statusCode).toBe(200);
  });
});
