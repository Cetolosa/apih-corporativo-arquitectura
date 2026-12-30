/* Edición concurrente fuera de los formularios principales, y línea base automática sin permiso de montos */
import { describe, it, expect, beforeEach } from 'vitest';
import { Mundo, ADMIN, ED_TI } from './helpers.js';
import { COMANDOS } from '../src/commands/index.js';

let m: Mundo, id: string;
const cmd = (email: string, n: string, a: any = {}): Promise<any> => m.como(email, ctx => COMANDOS[n].run(ctx, a));
const prj = (): any => m.fila('APIH_Proyectos', id);
const conflicto = { code: '40001' };

beforeEach(async () => {
  m = new Mundo();
  id = (await cmd(ADMIN, 'apih_guardar_iniciativa', { p_tipo: 'Proyecto', p_datos: { titulo: 'Base', lider: 'Eva TI', area: 'TI', motivoAlta: 'x', inicioPlan: '2026-10-01', finPlan: '2027-03-31' } })).id;
});

describe('edición concurrente con p_antes', () => {
  it('documento: el segundo guardado no sobrescribe', async () => {
    const d = { nombre: 'Acta', tipo: 'Acta', url: 'https://x.sharepoint.com/a', nota: '' };
    const doc = (await cmd(ADMIN, 'apih_guardar_documento', { p_ini: id, p_datos: d })).id;
    const guardar = (q: string, nombre: string) => cmd(q, 'apih_guardar_documento', { p_ini: id, p_id: doc, p_datos: { ...d, nombre }, p_antes: d });
    await guardar(ADMIN, 'Primera');
    await expect(guardar(ADMIN, 'Segunda')).rejects.toMatchObject(conflicto);
    expect(m.fila('APIH_Documentos', doc).nombre).toBe('Primera');
  });
  it('actualización semanal', async () => {
    const enviar = (q: string, logros: string) => cmd(q, 'apih_actualizacion_semanal', { p_id: id, p_datos: { avance: 0, logros }, p_antes: { avance: 0, logros: '' } });
    await cmd(ADMIN, 'apih_actualizacion_semanal', { p_id: id, p_datos: { avance: 0, logros: 'uno' } });
    await expect(enviar(ED_TI, 'dos')).rejects.toMatchObject(conflicto);
    expect(prj().logros).toBe('uno');
  });
  it('subfase', async () => {
    const d = { nombre: 'S', fase: 'Planificación', inicio: '', fin: '', resp: '', desc: '' };
    const sf = (await cmd(ADMIN, 'apih_guardar_subfase', { p_ini: id, p_datos: d })).id;
    const antes = prj().subfases[0];
    await cmd(ADMIN, 'apih_guardar_subfase', { p_ini: id, p_id: sf, p_datos: { ...antes, resp: 'Ada' } });
    await expect(cmd(ED_TI, 'apih_guardar_subfase', { p_ini: id, p_id: sf, p_datos: { ...antes, resp: 'Eva' }, p_antes: antes })).rejects.toMatchObject(conflicto);
    expect(prj().subfases[0].resp).toBe('Ada');
  });
  it('cambio de estado y nota de fase', async () => {
    const antes = { fase: prj().fase, estado: prj().estado };
    await cmd(ADMIN, 'apih_transicion', { p_id: id, p_estado: 'Pausado', p_motivo: 'x', p_rev: '2026-12-01' });
    await expect(cmd(ED_TI, 'apih_transicion', { p_id: id, p_estado: 'Cancelado', p_motivo: 'y', p_antes: antes })).rejects.toMatchObject(conflicto);
    expect(prj().estado).toBe('Pausado');
    await cmd(ADMIN, 'apih_nota_fase', { p_ini: id, p_fase: 'Planificación', p_nota: 'uno' });
    await expect(cmd(ED_TI, 'apih_nota_fase', { p_ini: id, p_fase: 'Planificación', p_nota: 'dos', p_antes: { nota: '' } })).rejects.toMatchObject(conflicto);
  });
  it('quitar un tema por número de orden no quita otro', async () => {
    const com = (await cmd(ADMIN, 'apih_guardar_comite', { p_datos: { nombre: 'C', fecha: '2026-11-05' } })).id;
    for (const t of ['A', 'B', 'C']) await cmd(ADMIN, 'apih_comite_agregar', { p_id: com, p_col: 'temas', p_item: { t } });
    await cmd(ADMIN, 'apih_comite_quitar', { p_id: com, p_col: 'temas', p_ref: '0' });
    await expect(cmd(ADMIN, 'apih_comite_quitar', { p_id: com, p_col: 'temas', p_ref: '1', p_antes: { t: 'B' } })).rejects.toMatchObject(conflicto);
    expect(m.fila('APIH_Comites', com).temas.map((x: any) => x.t)).toEqual(['B', 'C']);
  });
  it('un dato que otra persona dejó vacío también es un cambio', async () => {
    const h = (await cmd(ADMIN, 'apih_guardar_hito', { p_datos: { ini: id, nombre: 'H', fecha: '2026-11-01', desc: 'v0' } })).id;
    await cmd(ADMIN, 'apih_guardar_hito', { p_id: h, p_datos: { desc: '' } });
    await expect(cmd(ED_TI, 'apih_guardar_hito', { p_id: h, p_datos: { desc: 'v1' }, p_antes: { desc: 'v0' } })).rejects.toMatchObject(conflicto);
  });
  it('abordar o ver una nota ya marcada conserva quién la marcó (sin cambio de pantalla)', async () => {
    const n = (await cmd(ADMIN, 'apih_nota_guardar', { p_datos: { ini: id, tipo: 'interna', texto: 't' } })).id;
    m.backend.perfiles.get(ED_TI)!.gobierna = true;
    for (const q of [ADMIN, ED_TI]) {
      await cmd(q, 'apih_nota_estado', { p_id: n, p_estado: 'Abordado' });
      await cmd(q, 'apih_nota_visto', { p_ids: [n] });
    }
    expect(m.fila('APIH_Notas', n)).toMatchObject({ por: 'Ada Admin', vistoPor: 'Ada Admin' });
  });
});

describe('línea base automática sin permiso de montos', () => {
  it('guarda el presupuesto real y no lo devuelve', async () => {
    await cmd(ADMIN, 'apih_guardar_iniciativa', { p_id: id, p_datos: { presupuesto: 987654 } });
    for (const nombre of ['H1', 'H2']) await cmd(ADMIN, 'apih_guardar_hito', { p_datos: { ini: id, nombre, fecha: '2027-01-15', fase: 'Ejecución' } });
    const r = await cmd(ED_TI, 'apih_transicion', { p_id: id, p_fase: 'Ejecución' });
    expect(prj().base.pres).toBe(987654);
    expect(JSON.stringify(r)).not.toContain('987654');
  });
});
