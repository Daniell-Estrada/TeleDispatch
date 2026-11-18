# 06 - Evidencia de uso de agentes de IA

Este registro lista solo los agentes que realmente se usaron, según el plan `.omo/plans/domiciliarios-eje.md`, el ledger `.omo/ulw-execute/ledger.jsonl` y los archivos de evidencia. Donde el modelo no quedó registrado se indica "modelo no registrado". La última columna debe ser completada por el estudiante tras revisar cada resultado; no se afirma que lo haya hecho.

| Agente | Modelo | Tarea | Instrucciones dadas | Resultado | Qué validó el estudiante |
| --- | --- | --- | --- | --- | --- |
| Agente de arquitectura (asesor) | modelo no registrado | Recomendar la pila tecnológica | Proponer arquitectura para un aplicativo de domicilios en Telegram con aislamiento entre negocios | Recomendó TypeScript + grammY + PostgreSQL; el usuario confirmó la recomendación | Pendiente de validación por el estudiante |
| plan-reviewer | modelo no registrado | Revisar el plan de trabajo `domiciliarios-eje.md` | Revisión de alta precisión del plan antes de ejecutar | Aprobado (OKAY) según las notas del proyecto; no hay un archivo de revisión del plan en la evidencia | Pendiente de validación por el estudiante |
| Ejecutor de los todos 1 a 4 (agente no registrado) | modelo no registrado | Todos 1 a 4: andamiaje, esquema, autenticación y roles, configuración del negocio | Alcance de cada todo en el plan (estructura TypeScript/grammY/PostgreSQL, migraciones 0001 a 0003, RLS, `/start` y `/business`) | Evidencia en `task-1` a `task-4`; el ledger no registra a su ejecutor | Pendiente de validación por el estudiante |
| backend-coding-agent | modelo no registrado | Todo 5: zonas y tarifas | Alcance del todo 5 del plan | Hecho; 49 pruebas pasan, 0 fallan (ledger) | Pendiente de validación por el estudiante |
| backend-coding-agent | modelo no registrado | Todo 6: vinculación de empleados y domiciliarios | Alcance del todo 6 del plan | Hecho; migración 0004; 60 pruebas pasan (ledger) | Pendiente de validación por el estudiante |
| backend-coding-agent | modelo no registrado | Todo 7: registro conversacional de pedidos | Alcance del todo 7 del plan | Hecho; migración 0005; 122 pruebas pasan (ledger) | Pendiente de validación por el estudiante |
| backend-coding-agent | modelo no registrado | Todo 8: máquina de estados y registro de eventos | Alcance del todo 8 del plan | Hecho; 115 pruebas pasan (ledger) | Pendiente de validación por el estudiante |
| backend-coding-agent | modelo no registrado | Todo 9: avance, cancelación y despacho | Alcance del todo 9 del plan | Hecho; 132 pruebas pasan (ledger) | Pendiente de validación por el estudiante |
| backend-coding-agent | modelo no registrado | Todo 10: vista y estados del domiciliario | Alcance del todo 10 del plan | Hecho; 138 pruebas pasan (ledger) | Pendiente de validación por el estudiante |
| backend-coding-agent | anthropic-subscription/claude-sonnet-5-5 (registrado en el ledger) | Todo 11: confirmación y consulta de estado del cliente | Alcance del todo 11 del plan | Hecho; migración 0006; 148 pruebas pasan (ledger) | Pendiente de validación por el estudiante |
| backend-coding-agent | modelo no registrado | Todo 12: historial y reportes | Alcance del todo 12 del plan | Hecho; 156 pruebas pasan (ledger) | Pendiente de validación por el estudiante |
| backend-coding-agent | modelo no registrado | Todo 13: pruebas automatizadas de permisos, estados y flujos | Alcance del todo 13 del plan | Hecho; 181 pruebas pasan, 0 fallan; verificación de mutación en una copia: las pruebas de aislamiento fallaron como se esperaba (ledger) | Pendiente de validación por el estudiante |
| Revisor de gate (nombre exacto del agente no registrado) | modelo no registrado | Revisión de los todos 1, 2 y 3 | Revisar el entregable contra el plan y reproducir los criterios de aceptación | APPROVE en los tres: `.omo/evidence/domiciliarios-eje-gate-review.md` (todo 1), `...-todo2-gate-review.md`, `...-todo3-gate-review.md` | Pendiente de validación por el estudiante |
| Agente redactor de los documentos (nombre no registrado) | modelo no registrado | Todo 14: documentos SDD (este documento incluido) | Alcance del todo 14 del plan | Documentos 01 a 06 creados; ver evidencia del todo 14 | Pendiente de validación por el estudiante |

## Notas

- El ledger solo contiene entradas de los todos 5 a 13. Los ejecutores de los todos 1 a 4 no están registrados en él; por eso esa fila no les atribuye ni agente ni modelo.
- En las filas de los todos 5 a 13 el ledger indica "direct dispatch, no category", por lo que las categorías del plan no se aplicaron.
- Todo el código y los documentos generados por agentes deben ser revisados por el estudiante antes de la entrega; esa revisión está pendiente.
