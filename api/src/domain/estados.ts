/* Estados de una iniciativa que se fijan sin compuertas y lo que cada uno exige: la misma regla para «Cambiar estado» y para importar. */
export const estadosSinCompuerta = (esProp: boolean): string[] => (esProp ? ['Vigente', 'En espera', 'Stand By', 'Rechazada', 'Retirada'] : ['En curso', 'Pausado', 'Stand By', 'Cancelado']);
export const pideMotivo = (estado: string): boolean => ['En espera', 'Pausado', 'Stand By', 'Rechazada', 'Retirada', 'Cancelado'].includes(estado);
export const pideRevision = (estado: string): boolean => ['En espera', 'Pausado'].includes(estado);
