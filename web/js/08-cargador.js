// El generador de láminas (08a–08g) pesa cerca de un cuarto de la aplicación: se pide aparte, después de pintar la primera pantalla.
export let GENE = null;
let pedido = null;
export const cargarGenerador = () => pedido || (pedido = import('./08g-generador-ensamble.js').then(m => (GENE = m.GENE)).catch(e => { pedido = null; throw e; }));
