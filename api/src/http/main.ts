import { cargarConfig } from './config.js';
import { crearApp } from './app.js';
import { Servicio } from '../servicio.js';
import { MemoriaBackend } from '../store/memoria.js';
import { AzureSqlBackend } from '../store/azuresql.js';
import { VerificadorDev, VerificadorEntra } from './auth.js';

const cfg = cargarConfig();
const backend = cfg.almacen === 'azuresql' ? new AzureSqlBackend(cfg.sql!) : new MemoriaBackend();
const app = await crearApp({ servicio: new Servicio(backend), verificador: cfg.auth === 'entra' ? new VerificadorEntra(cfg.entra) : new VerificadorDev(), config: cfg });
for (const s of ['SIGTERM', 'SIGINT'] as const) process.on(s, async () => { await app.close(); if (backend instanceof AzureSqlBackend) await backend.cerrar(); process.exit(0); });
await app.listen({ port: cfg.puerto, host: '0.0.0.0' });
