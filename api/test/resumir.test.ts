import { describe, expect, it } from 'vitest';
import { cargarResumenes } from '../src/tools/resumir.js';
import { MemoriaBackend } from '../src/store/memoria.js';

describe('carga inicial del resumen', () => {
  it('avanza por lotes hasta que no quedan pendientes', async () => {
    const b = new MemoriaBackend(), pendientes = ['a', 'b', 'c', 'd', 'e'], hechos: string[] = [], lotes: number[] = [];
    const commit = b.commit.bind(b);
    Object.assign(b, {
      resumenPendiente: async (n: number) => pendientes.slice(0, n),
      commit: async (cambios: Parameters<MemoriaBackend['commit']>[0]) => {
        for (const c of cambios) if (c.t === 'resumen') { hechos.push(c.id); pendientes.splice(pendientes.indexOf(c.id), 1); }
        await commit(cambios.filter(c => c.t !== 'resumen'));
      },
    });
    expect(await cargarResumenes(b, 2, n => lotes.push(n))).toBe(5);
    expect(hechos).toEqual(['a', 'b', 'c', 'd', 'e']);
    expect(lotes).toEqual([2, 4, 5]);
  });
});
