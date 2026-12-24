import fs from 'node:fs';
import { MemoriaBackend } from '../src/store/memoria.js';
import { UnitOfWork, type Clock } from '../src/store/uow.js';
import { Ctx, type Principal } from '../src/domain/ctx.js';
import type { Perfil } from '../src/store/types.js';

export const ADMIN = 'admin@aramark.cl', ED_TI = 'editor.ti@aramark.cl', ED_OP = 'editor.op@aramark.cl', LECTOR = 'lector@aramark.cl', RESTR = 'restringido@aramark.cl';

export function perfil(p: Partial<Perfil> & { email: string }): Perfil {
  return { nombre: p.email.split('@')[0], rol: 'editor', app_rol: 'Colaborador', areas: [], ve_todo: false, ve_montos: false, gobierna: false, activo: true, cargo: '', capacidad: null, proyectos: [], pendiente: false, solicitado: null, ...p };
}
export class Mundo {
  backend = new MemoriaBackend();
  reloj = { t: new Date('2026-10-28T15:00:00Z') };
  clock: Clock = { now: () => this.reloj.t };
  constructor() {
    this.backend.meta.campos = JSON.parse(fs.readFileSync(new URL('./contrato/campos_permitidos.json', import.meta.url), 'utf8'));   // como en la base: con catálogo
    for (const p of [
      perfil({ email: ADMIN, rol: 'admin', app_rol: 'Administra', nombre: 'Ada Admin', ve_montos: true }),
      perfil({ email: ED_TI, rol: 'editor', areas: ['TI'], nombre: 'Eva TI' }),
      perfil({ email: ED_OP, rol: 'editor', areas: ['Operaciones'], nombre: 'Omar Op' }),
      perfil({ email: LECTOR, rol: 'lector', app_rol: 'Invitado', areas: ['TI'], nombre: 'Lia Lector' }),
      perfil({ email: RESTR, rol: 'editor', areas: [], proyectos: ['PRJ-001'], nombre: 'Rita Restringida' }),
    ]) this.backend.perfiles.set(p.email, p);
  }
  /** Ejecuta una solicitud completa (transacción) como `email` */
  async como<T>(email: string | null, fn: (ctx: Ctx) => Promise<T>, extra: Partial<Principal> = {}): Promise<T> {
    return this.backend.exclusivo(async () => {
      const uow = new UnitOfWork(this.backend, this.clock);
      const ctx = new Ctx(uow, { email, ...extra });
      const r = await fn(ctx);
      await uow.commit();
      return r;
    });
  }
  /** Siembra filas como el servidor */
  async sembrar(filas: { lista: string; id: string; j: any }[]): Promise<void> {
    const { escribirFila } = await import('../src/domain/pipeline.js');
    await this.como(null, async ctx => { for (const f of filas) await escribirFila(ctx, f.lista, f.id, 'p1.' + JSON.stringify({ ...f.j, id: f.id })); }, { service: true });
  }
  fila(lista: string, id: string): any { const r = this.backend.rows.get(lista + '\u0001' + id); return r ? JSON.parse(r.datos.slice(3)) : undefined; }
}
