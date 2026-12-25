// Carga inicial del resumen de iniciativas (V019): npm run resumir
// Se puede cortar y volver a ejecutar; cada lote es una transacción y los guardados de las personas entran entre lotes.
import { pathToFileURL } from 'node:url';
import { cargarConfig } from '../http/config.js';
import { AzureSqlBackend } from '../store/azuresql.js';
import { ponerAlDia } from '../domain/resumen.js';
import type { Backend } from '../store/types.js';

export async function cargarResumenes(backend: Backend, lote = 200, avisa: (total: number) => void = () => {}): Promise<number> {
  let total = 0;
  for (let n = await backend.exclusivo(() => ponerAlDia(backend, lote)); n; n = await backend.exclusivo(() => ponerAlDia(backend, lote))) avisa(total += n);
  return total;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const cfg = cargarConfig();
  if (cfg.almacen !== 'azuresql') throw new Error('resumir solo aplica con almacén azuresql');
  const backend = new AzureSqlBackend(cfg.sql!), t0 = Date.now();
  try {
    const total = await cargarResumenes(backend, 200, n => console.log(`${n} iniciativas resumidas`));
    console.log(`Listo: ${total} en ${Math.round((Date.now() - t0) / 1000)} s`);
  } finally { await backend.cerrar(); }
}
