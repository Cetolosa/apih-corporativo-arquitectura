/** montos escritos dentro del texto de la bitácora */
export const textoSinMontos = (t: string): string => t
  .replace(/(Presupuesto|Costo estimado): [^;]*/g, '$1: (reservado)')
  .replace(/(\[Misión del mes · Presupuesto\] (Consumido|Consumo confirmado sin cambios)).*$/s, '$1')
  .replace(/( presupuesto )-?[0-9][0-9.,]*/g, '$1(reservado)');
