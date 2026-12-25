/** búsqueda por inicio de palabra; los separadores son los mismos de apih.palabras (V014) */
const SEPARADORES = new Set([...String.raw`.,;:!?¡¿()[]{}<>"'«»“”‘’/\|+=*%$#@&^~-_—–·…` + '`', ' ', '\t', '\n', '\r', '\u00a0']);
export const palabras = (t: string): string[] => [...new Set([...t.toLowerCase()].map(c => (SEPARADORES.has(c) ? ' ' : c)).join('').split(' ').filter(Boolean).map(p => p.slice(0, 60)))];
/** palabras de lo que escribe la persona (hasta 6) */
export const terminos = (q: string): string[] => palabras(q).slice(0, 6);
