/* Servicio de aplicación: una solicitud = una unidad de trabajo. Las escrituras toman el bloqueo exclusivo y confirman al final; si algo falla, no se guarda nada. */
import { Ctx, type Principal } from './domain/ctx.js';
import { ApihError } from './lib/j.js';
import { UnitOfWork, type Clock } from './store/uow.js';
import type { Backend } from './store/types.js';

export class Servicio {
  constructor(public readonly backend: Backend, private readonly reloj: Clock = { now: () => new Date() }) {}

  async ejecutar<T>(p: Principal, escribe: boolean, fn: (ctx: Ctx) => Promise<T>, op?: string, alConfirmar?: (escritos: [string, string][] | null) => void): Promise<T> {
    const quien = p.email ?? '';
    const correr = async (confirmar: boolean): Promise<T> => {
      // con el bloqueo tomado: la operación (cabecera x-apih-op) se anota en la misma transacción que sus cambios
      if (confirmar && op && quien && await this.backend.yaAplicada(quien, op)) throw new ApihError('esta operación ya se había guardado', '23505');
      const uow = new UnitOfWork(this.backend, this.reloj);
      const ctx = new Ctx(uow, p);
      const r = await fn(ctx);
      if (confirmar) { if (op && quien) uow.operacion(quien, op); const escritos = alConfirmar ? uow.escritos() : null; await uow.commit(); alConfirmar?.(escritos); }
      return r;
    };
    return escribe ? this.backend.exclusivo(() => correr(true)) : correr(false);
  }
  /** Ejecuta y descarta (validación sin guardar: «simular») */
  simular<T>(p: Principal, fn: (ctx: Ctx) => Promise<T>): Promise<T> {
    return this.backend.exclusivo(async () => { const uow = new UnitOfWork(this.backend, this.reloj); return fn(new Ctx(uow, p)); });
  }
}
