// Tarea diaria de los tenedores (V031): npm run tenedores
// Marca la cartera como pendiente para el día y la recalcula por tandas; si se corta, se puede volver a ejecutar.
import { pathToFileURL } from 'node:url';
import { cargarConfig } from '../http/config.js';
import { AzureSqlBackend } from '../store/azuresql.js';
import { ponerTenedoresAlDia } from '../commands/tenedores.js';
import { Ctx } from '../domain/ctx.js';
import { UnitOfWork, relojReal } from '../store/uow.js';
import type { Backend } from '../store/types.js';

export async function cargarTenedores(backend: Backend, lote = 200, avisa: (total: number) => void = () => {}): Promise<number> {
  await backend.exclusivo(async () => backend.tenedoresNuevoDia!(await new Ctx(new UnitOfWork(backend, relojReal), { email: null, service: true }).hoy()));
  let total = 0;
  for (let n = await backend.exclusivo(() => ponerTenedoresAlDia(backend, lote)); n; n = await backend.exclusivo(() => ponerTenedoresAlDia(backend, lote))) avisa(total += n);
  return total;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const cfg = cargarConfig();
  if (cfg.almacen !== 'azuresql') throw new Error('tenedores solo aplica con almacén azuresql');
  const backend = new AzureSqlBackend(cfg.sql!), t0 = Date.now();
  try {
    const total = await cargarTenedores(backend, 200, n => console.log(`${n} proyectos calculados`));
    console.log(`Listo: ${total} en ${Math.round((Date.now() - t0) / 1000)} s`);
  } finally { await backend.cerrar(); }
}
