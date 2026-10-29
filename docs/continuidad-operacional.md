# Plan de Continuidad Operacional · APIH Corporativo

Borrador para revisión de TI (Política §16, §27). Versión 2 · 29-10-2026. Lo marcado **[TI]** requiere datos o decisiones de TI.

## 1. Alcance y criticidad
APIH apoya el seguimiento de iniciativas y proyectos; no procesa pagos ni datos de clientes. Criticidad propuesta: **media** **[TI confirma]**.

| Objetivo | Valor propuesto | Cómo se logra |
|---|---|---|
| RTO (tiempo de recuperación) | 4 h hábiles | Despliegue repetible por pipeline (artefacto único) e infraestructura con Terraform. |
| RPO (pérdida máxima de datos) | 15 min | Respaldo continuo de Azure SQL con restauración a un punto en el tiempo **[TI configura retención]**. |

## 2. Componentes y recuperación
| Componente | Falla típica | Recuperación |
|---|---|---|
| SPA (Static Web App) | Publicación defectuosa | Reejecutar el pipeline con el artefacto anterior. |
| API (Container App) | Revisión defectuosa o caída | Volver a la revisión anterior del Container App; sondas `/salud` y `/listo`; réplicas ≥ 2 en producción **[TI]**. |
| Azure SQL | Borrado o corrupción lógica | Restauración a un punto en el tiempo a una base nueva y cambio de conexión; las migraciones son solo hacia adelante (ver `docs/despliegue.md` §Reversión). |
| Entra ID | Caída del proveedor | Fuera de alcance de APIH; sin sesión no se puede operar. Comunicar a usuarios. |
| Pipeline / repositorio | No disponible | Despliegue manual con los mismos scripts (`tools/`) desde el artefacto, con aprobación de TI. |

## 3. Respaldo y restauración
1. Respaldo automático de Azure SQL (retención mínima 7 días en dev, 35 en producción) **[TI]**.
2. Auditoría (`apih.auditoria`) es de solo-agregar: permite reconstruir qué cambió y quién.
3. Exportación JSON desde la aplicación (rol Administra) como copia adicional de las iniciativas.
4. Prueba de restauración: una vez en dev antes del 27-11 y luego semestral; se deja evidencia.

## 4. Incidentes
| Severidad | Ejemplo | Respuesta |
|---|---|---|
| 1 | Datos expuestos o acceso indebido | Desactivar el grupo de Entra afectado, aislar el Container App, avisar a Seguridad de TI de inmediato. |
| 2 | Aplicación caída | Revisar `/salud`, `/listo`, logs por `X-Request-Id`; volver a la revisión anterior. |
| 3 | Error acotado de una función | Corregir por PR; sin corte de servicio. |

## 5. Comunicación y pruebas
- Aviso a usuarios por Teams (canal del servicio) **[TI define canal]**.
- Revisión anual de este plan y tras cualquier cambio de arquitectura.
