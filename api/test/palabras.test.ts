import { describe, it, expect } from 'vitest';
import { palabras, terminos } from '../src/domain/palabras';

describe('búsqueda por inicio de palabra', () => {
  it('separa por signos y espacios, sin repetir y en minúsculas', () => {
    expect(palabras('Propuesta: PRJ-002 (propuesta)\nÑandú 1.500')).toEqual(['propuesta', 'prj', '002', 'ñandú', '1', '500']);
  });
  it('limita los términos y descarta solo signos', () => {
    expect(terminos('... --')).toEqual([]);
    expect(terminos('a b c d e f g h')).toHaveLength(6);
  });
});
