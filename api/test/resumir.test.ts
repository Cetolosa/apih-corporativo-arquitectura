import { describe, expect, it } from 'vitest';
import { cargarResumenes } from '../src/tools/resumir.js';
import { ponerAlDia } from '../src/domain/resumen.js';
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

describe('resúmenes pendientes al guardar', () => {
  const falso = (total: number, demora: number) => {
    const b = new MemoriaBackend(), pendientes = Array.from({ length: total }, (_, k) => 'i' + k);
    const commit = b.commit.bind(b);
    Object.assign(b, {
      resumenPendiente: async (n: number) => { await new Promise(r => setTimeout(r, demora)); return pendientes.slice(0, n); },
      commit: async (cambios: Parameters<MemoriaBackend['commit']>[0]) => {
        for (const c of cambios) if (c.t === 'resumen') pendientes.splice(pendientes.indexOf(c.id), 1);
        await commit(cambios.filter(c => c.t !== 'resumen'));
      },
    });
    return { b, pendientes };
  };
  it('sin plazo calcula hasta el tope', async () => {
    const { b, pendientes } = falso(500, 0);
    expect(await ponerAlDia(b, 200)).toBe(200);
    expect(pendientes.length).toBe(300);
  });
  it('con plazo corta entre grupos: el atraso de una carga masiva no lo paga un guardado', async () => {
    const { b, pendientes } = falso(500, 30);
    const hechos = await ponerAlDia(b, 200, 1);
    expect(hechos).toBe(20);
    expect(pendientes.length).toBe(480);
  });
});
