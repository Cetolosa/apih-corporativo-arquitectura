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
import { archivo } from './archivo.js';
import { presentaciones } from './presentaciones.js';
import { notas } from './notas.js';
import { trabajoCmd } from './trabajo.js';
import { contadoresCmd } from './contadores.js';
import { inicioCmd } from './inicio.js';
import { capacidadCmd } from './capacidad.js';
import { metodologia } from './metodologia.js';
import { ajustes } from './ajustes.js';
import { analisis } from './analisis.js';
import { resumenEjecutivoCmd } from './resumenEjecutivo.js';
import { hojaruta } from './hojaruta.js';
import { listas } from './listas.js';
import { registrosCmd } from './listaRegistros.js';
import { listasPortafolio } from './listaPortafolio.js';
import { listasCalendario } from './listaCalendario.js';
import { listasTramites } from './listasTramites.js';

export const COMANDOS: Record<string, Def> = { ...acceso, ...ciclo, ...hitos, ...gestion, ...iniciativa, ...comites, ...seguimiento, ...importacion, ...archivo, ...presentaciones, ...notas, ...trabajoCmd, ...metodologia, ...ajustes, ...hojaruta, ...analisis, ...listas, ...listasTramites, ...listasPortafolio, ...listasCalendario, ...registrosCmd, ...contadoresCmd, ...inicioCmd, ...capacidadCmd, ...resumenEjecutivoCmd };
