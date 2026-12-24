/* Servicio de aplicación: una solicitud = una unidad de trabajo. Las escrituras toman el bloqueo exclusivo y confirman al final; si algo falla, no se guarda nada. */
import { Ctx, type Principal } from './domain/ctx.js';
import { ApihError } from './lib/j.js';
import { UnitOfWork, type Clock } from './store/uow.js';
import type { Backend } from './store/types.js';

export class Servicio {
  constructor(public readonly backend: Backend, private readonly reloj: Clock = { now: () => new Date() }) {}

  /* Operaciones ya aplicadas (cabecera x-apih-op). En memoria del proceso: dura lo que dure la instancia; persistirlas es parte del paso 4 */
  private readonly aplicadas = new Set<string>();

  async ejecutar<T>(p: Principal, escribe: boolean, fn: (ctx: Ctx) => Promise<T>, op?: string): Promise<T> {
    const clave = op ? JSON.stringify([p.email, op]) : '';
    const correr = async (confirmar: boolean): Promise<T> => {
      if (confirmar && clave && this.aplicadas.has(clave)) throw new ApihError('esta operación ya se había guardado', '23505');
      const uow = new UnitOfWork(this.backend, this.reloj);
      const ctx = new Ctx(uow, p);
      const r = await fn(ctx);
      if (confirmar) await uow.commit();
      if (confirmar && clave) { this.aplicadas.add(clave); if (this.aplicadas.size > 5000) this.aplicadas.delete(this.aplicadas.values().next().value!); }
      return r;
    };
    return escribe ? this.backend.exclusivo(() => correr(true)) : correr(false);
  }
  /** Ejecuta y descarta (validación sin guardar: «simular») */
  simular<T>(p: Principal, fn: (ctx: Ctx) => Promise<T>): Promise<T> {
    return this.backend.exclusivo(async () => { const uow = new UnitOfWork(this.backend, this.reloj); return fn(new Ctx(uow, p)); });
  }
}
