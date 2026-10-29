/* V5 · «Completar con archivo»: la vista previa y la aplicación se deciden en el servidor (apih_importar_proyecto) */
process.env.LOG_LEVEL = 'silent';
import { describe, it, expect, beforeAll } from 'vitest';
import { crearApp } from '../src/http/app.js';
import { VerificadorDev } from '../src/http/auth.js';
import { Servicio } from '../src/servicio.js';
import { MemoriaBackend } from '../src/store/memoria.js';
import type { Config } from '../src/http/config.js';
import fs from 'node:fs';

const config: Config = { puerto: 0, entorno: 'dev', auth: 'dev', entra: { tenantId: '', audiencia: '' }, grupos: { admin: 'G-ADM', editor: 'G-ED', lector: 'G-LEC' }, origenes: [], frontDoorId: '', almacen: 'memoria' };
const ADM = ['ana@aramark.cl', 'G-ADM'];
let app: Awaited<ReturnType<typeof crearApp>>;
let ini: string, hito: string;
const cmd = (nombre: string, payload: any) => app.inject({ method: 'POST', url: '/api/v1/comandos/' + nombre, headers: { authorization: `Bearer dev:${ADM[0]}:${ADM[1]}` }, payload });
const lista = async (l: string) => (await app.inject({ url: '/api/v1/registros?lista=' + l, headers: { authorization: `Bearer dev:${ADM[0]}:${ADM[1]}` } })).json();
const deIni = async (l: string) => { const r = await lista(l); return (Array.isArray(r) ? r : r.filas ?? r.items ?? []).filter((x: any) => JSON.stringify(x).includes(ini)); };
const archivo = (extra: any) => ({ formato: 'apih-proyecto-archivo', proyecto_id: ini, ...extra });
const imp = (a: any, simular: boolean) => cmd('apih_importar_proyecto', { p_ini: ini, p_archivo: typeof a === 'string' ? a : JSON.stringify(a), p_simular: simular });

beforeAll(async () => {
  const backend = new MemoriaBackend();
  backend.meta.campos = JSON.parse(fs.readFileSync(new URL('./contrato/campos_permitidos.json', import.meta.url), 'utf8'));
  app = await crearApp({ servicio: new Servicio(backend), verificador: new VerificadorDev(), config });
  await cmd('apih_contexto', {});
  ini = (await cmd('apih_guardar_iniciativa', { p_tipo: 'Proyecto', p_datos: { titulo: 'Proyecto archivo', lider: 'Ana', area: 'TI', presupuesto: 1000, motivoAlta: 'prueba', inicioPlan: '2026-10-01', finPlan: '2027-03-31' } })).json().id;
  hito = (await cmd('apih_guardar_hito', { p_datos: { ini, nombre: 'Plan aprobado', fecha: '2026-11-05' } })).json().id;
});

describe('V5 · apih_importar_proyecto', () => {
  const contenido = () => archivo({
    proyecto: { logros: 'Avance de octubre', campoRaro: 1 },
    hitos: [{ id: hito, fecha: '2026-11-12' }, { nombre: 'Piloto', fase: 'Ejecución', fecha: '2027-01-15' }, { id: 'HIT-999', fecha: '2026-12-01' }],
    riesgos: [{ desc: 'Proveedor atrasa', prob: 5, imp: 5, dueno: 'Ana' }, { desc: 'Rotación del equipo', prob: 2, imp: 3, dueno: 'Ana', mit: 'Documentar' }],
  });

  it('simular arma la vista previa con las reglas del servidor y no guarda nada', async () => {
    const antes = (await deIni('APIH_Hitos')).length;
    const r = await imp(contenido(), true); expect(r.statusCode).toBe(200);
    const b = r.json();
    expect(b.vistaPrevia).toBe(true);
    expect(b.cambios.join('\n')).toMatch(/logros/);
    expect(b.cambios.join('\n')).toMatch(/Hito NUEVO: Piloto/);
    expect(b.cambios.join('\n')).toMatch(/Rotación del equipo/);
    const om = b.omitidos.join('\n');
    expect(om).toMatch(/Campo no editable por esta vía: campoRaro/);
    expect(om).toMatch(/HIT-999 no pertenece/);
    expect(om).toMatch(/Proveedor atrasa.*mitigación/);   // regla de riesgo crítico: la misma de apih_guardar_riesgo
    expect((await deIni('APIH_Hitos')).length).toBe(antes);
  });

  it('aplicar guarda lo válido y omite lo mismo que mostró la vista previa', async () => {
    const pre = (await imp(contenido(), true)).json();
    const r = (await imp(contenido(), false)).json();
    expect(r.vistaPrevia).toBe(false);
    expect(r.ok).toBe(pre.ok);
    expect(r.cambios).toEqual(pre.cambios);
    const hs = await deIni('APIH_Hitos');
    expect(JSON.stringify(hs)).toMatch(/Piloto/);
    expect(JSON.stringify(hs)).toMatch(/2026-11-12/);
    expect(JSON.stringify(await deIni('APIH_Riesgos'))).not.toMatch(/Proveedor atrasa/);
  });

  it('finPlan anterior a inicioPlan bloquea todo el archivo', async () => {
    const b = (await imp(archivo({ proyecto: { finPlan: '2026-01-01' }, hitos: [{ nombre: 'Otro', fecha: '2026-12-01' }] }), false)).json();
    expect(b.bloqueo).toMatch(/finPlan/);
    expect(b.ok).toBe(0);
    expect(JSON.stringify(await deIni('APIH_Hitos'))).not.toMatch(/"Otro"/);
  });

  it('acepta el JSON dentro de un bloque ``` y rechaza archivos de otro proyecto o mal formados', async () => {
    expect((await imp('```json\n' + JSON.stringify(archivo({})) + '\n```', true)).statusCode).toBe(200);
    expect((await imp({ formato: 'apih-proyecto-archivo', proyecto_id: 'PRJ-999' }, true)).statusCode).toBeGreaterThanOrEqual(400);
    expect((await imp('no es json', true)).statusCode).toBeGreaterThanOrEqual(400);
    expect((await imp({ formato: 'otro', proyecto_id: ini }, true)).statusCode).toBeGreaterThanOrEqual(400);
  });
});
