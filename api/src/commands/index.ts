/* Registro de comandos: los mismos nombres y argumentos (p_*) que las funciones apih_* del prototipo, para que la SPA cambie solo el transporte. */
import type { Def } from './tipos.js';
import { acceso } from './acceso.js';
import { ciclo } from './ciclo.js';
import { hitos } from './hitos.js';
import { gestion } from './gestion.js';
import { iniciativa } from './iniciativa.js';
import { comites } from './comites.js';
import { seguimiento } from './seguimiento.js';
import { importacion } from './importacion.js';

export const COMANDOS: Record<string, Def> = { ...acceso, ...ciclo, ...hitos, ...gestion, ...iniciativa, ...comites, ...seguimiento, ...importacion };
