# Validación final · SDD-SINGLE-FLOW-20261214-025
Proyecto: plugin_sdd · Cambio v1: Flujo SDD unico por proyecto, consolidacion de hilos redundantes y renumeracion determinista de requisitos
## HOST-d7c80e19-3567-4262-954b-9179de7edf0d · v1 · Host execution verification
ID: b8fbbcc6-fb0a-456d-8936-5c5c54344cff · Estado: passed

4 tasks completed with trusted host checks
### Metadatos del informe
```json
{
  "receipt_ids": [
    "0466e953-964c-4d95-a2ee-7ee315fc4f22",
    "0a568d2f-a506-48f6-965e-54a1495e1068",
    "174b167d-e5a6-4929-a008-303d15c7f4a4",
    "4491873a-a64e-41a6-a689-6eb90437d6be",
    "4d29ab0e-cb63-4ebc-8341-96ad91ed1559",
    "5d994f9b-93a9-42cd-befa-773ca7de21d5",
    "6112e9e0-fb6a-4662-bd53-3e57b0c31b53",
    "85c8f03d-3a22-4a41-bf17-2437f95251c5",
    "8bdbe2b2-b39a-402b-8bfe-89f00b69eeeb",
    "a9ccf987-f9ac-4a7e-9f6a-025d527a0d80",
    "bc1adaaf-ff81-4b3c-a25f-aee7cd10f237",
    "ceb671be-f274-42dc-9c92-4e23bab00a56",
    "ecfdc07c-8217-47c7-9f7c-beee83b3bd1f",
    "f1200534-b30f-4815-8c12-00f0fcca3d0c",
    "fa9184d8-a197-41d1-b80b-de200c9b59de"
  ],
  "execution_run_id": "d7c80e19-3567-4262-954b-9179de7edf0d"
}
```
## Candidato final
ID: 652a12e1-2173-45b2-ba81-21c6d23b7896
SHA-256: c7f4003f356a79e5096e49a81117f88fbc9a53033b9ee6157f461d269beba6f5
```json
{
  "run_id": "d7c80e19-3567-4262-954b-9179de7edf0d",
  "schema": 1,
  "artifacts": {
    "Risk": [],
    "Task": [
      {
        "title": "Presentar inventario y estados en el Canvas SDD",
        "status": "done",
        "task_id": "07f07ff5-dd07-48e4-8e31-1a18d1fae1bd",
        "in_scope": [
          "Presentación en el Canvas de inventario válido, previsiones, bloqueos y estados de interfaz.",
          "Representación de datos del servidor como texto seguro y solo de lectura."
        ],
        "task_key": "canvas-flow-inventory-presentation-v4",
        "change_id": "73c59183-cd53-4aa0-831d-1a6a65710b64",
        "objective": "Añadir al Canvas SDD la presentación de un inventario ya validado, mostrando flujos, clasificación, cambio canónico, previsiones de renumeración y bloqueos; representar estados vacíos, carga, error, indisponibilidad y bloqueo de forma diferenciada y sin acciones de mutación.",
        "created_at": "2026-12-16T06:11:09.949995+00:00",
        "project_id": "6e2a61bf-2277-4a14-97cd-8099d2ccb7fe",
        "updated_at": "2026-12-16T07:49:28.967646+00:00",
        "out_of_scope": [
          "Editar fuera de plugin_sdd_v02-main/.",
          "Implementar backend, persistencia, escritura, consolidación, selección/recalculo de claves, renumeración, SQL, migraciones o cambios en mcp_sdd."
        ],
        "task_plan_id": "54c272c8-a6ff-4a39-bfc8-8975e6560a2c",
        "traceability": [
          {
            "version": 4,
            "references": [
              "RF-02",
              "RF-03",
              "AC1",
              "AC2"
            ],
            "artifact_id": "54405256-6798-4a99-a7bf-a533b7fa4d1b",
            "artifact_type": "specification"
          },
          {
            "version": 2,
            "references": [
              "AC1",
              "AC2"
            ],
            "artifact_id": "321ad6c1-dfd7-4e3d-95af-54ef9ca52e65",
            "artifact_type": "requirement"
          }
        ],
        "code_examples": [],
        "current_version": 4,
        "input_artifacts": [
          {
            "version": 4,
            "artifact_id": "54405256-6798-4a99-a7bf-a533b7fa4d1b",
            "artifact_type": "specification"
          },
          {
            "version": 2,
            "artifact_id": "321ad6c1-dfd7-4e3d-95af-54ef9ca52e65",
            "artifact_type": "requirement"
          }
        ],
        "required_skills": [],
        "expected_outputs": [
          {
            "path": "plugin_sdd_v02-main/src/ui/requirementsCanvas.ts",
            "description": "Presentación accesible y de solo lectura del inventario de flujos y sus estados en el Canvas SDD."
          }
        ],
        "failure_handling": [],
        "rejection_reason": null,
        "specification_id": "54405256-6798-4a99-a7bf-a533b7fa4d1b",
        "acceptance_checks": [
          "AC1 — Inventario y estados de Canvas: al abrir/actualizar, para una respuesta válida se muestran conteo, clasificación, clave/identidad del cambio canónico si existe, flujos asociados y estado. Distinguir visualmente carga, cero flujos, error/estructura inválida, indisponibilidad y bloqueo funcional. En `FLUJO_UNICO` señalar el flujo canónico solo si lo marca la respuesta validada; nunca inferirlo localmente.",
          "AC2 — Variantes del inventario: con `SIN_FLUJO`, `flow_count=0`, `canonical_change_id=null` y arrays vacíos, mostrar la indicación recibida del backend sin crear un cambio. Con un flujo, mostrar ese flujo canónico. Con `MULTI_FLUJO` y más de un flujo, mostrar cada flujo y su estado, cada previsión `old_key`/`new_key` ligada a `requirement_id` y cada bloqueo por código/mensaje y `artifact_id` cuando exista, con orientación de acción sin ejecutar cambios. Arrays `renumberings=[]` y `blockers=[]` se muestran como ausencia de elementos, no como error. La vista no ofrece acción de escritura o consolidación.",
          "Los mensajes, claves y demás textos procedentes del servidor se representan como texto literal seguro, nunca se interpretan como HTML; el Canvas no expone secretos ni ofrece controles para escritura, consolidación o saneamiento."
        ],
        "implementation_notes": null
      },
      {
        "title": "Integrar consulta, selección vigente y reintento en Canvas",
        "status": "done",
        "task_id": "43a93393-443b-4756-a5f2-4108550345fc",
        "in_scope": [
          "Integrar cliente/validador/presentación en el Canvas existente; vincular datos a selección y soportar actualización y reintento.",
          "Conservar disponibilidad de las funciones existentes ante herramienta no anunciada, indisponible o incompatible."
        ],
        "task_key": "canvas-flow-inventory-integration-v4",
        "change_id": "73c59183-cd53-4aa0-831d-1a6a65710b64",
        "objective": "Conectar el Canvas con el cliente MCP y el validador, limpiar datos al cambiar selección, descartar respuestas tardías de otra selección, y habilitar reintentos ante indisponibilidad o incompatibilidad. Mantener el flujo estrictamente de solo lectura y conservar operativas las funciones existentes de requisitos, validación, specs, planes y tareas.",
        "created_at": "2026-12-16T06:11:09.993076+00:00",
        "project_id": "6e2a61bf-2277-4a14-97cd-8099d2ccb7fe",
        "updated_at": "2026-12-16T16:44:47.261927+00:00",
        "out_of_scope": [
          "Editar fuera de plugin_sdd_v02-main/.",
          "Crear tests o fixtures del harness como entregables/tareas adicionales.",
          "Realizar escritura, consolidación, persistencia, auditoría, selección/recalculo de claves, renumeración, SQL, migraciones o cambios en mcp_sdd."
        ],
        "task_plan_id": "54c272c8-a6ff-4a39-bfc8-8975e6560a2c",
        "traceability": [
          {
            "version": 4,
            "references": [
              "RF-03",
              "RF-04",
              "RF-05",
              "RF-06",
              "AC4",
              "AC5"
            ],
            "artifact_id": "54405256-6798-4a99-a7bf-a533b7fa4d1b",
            "artifact_type": "specification"
          },
          {
            "version": 2,
            "references": [
              "AC3",
              "AC4",
              "AC5"
            ],
            "artifact_id": "321ad6c1-dfd7-4e3d-95af-54ef9ca52e65",
            "artifact_type": "requirement"
          }
        ],
        "code_examples": [],
        "current_version": 8,
        "input_artifacts": [
          {
            "version": 4,
            "artifact_id": "54405256-6798-4a99-a7bf-a533b7fa4d1b",
            "artifact_type": "specification"
          },
          {
            "version": 2,
            "artifact_id": "321ad6c1-dfd7-4e3d-95af-54ef9ca52e65",
            "artifact_type": "requirement"
          }
        ],
        "required_skills": [],
        "expected_outputs": [
          {
            "path": "plugin_sdd_v02-main/src/ui/sddRequirementsView.ts",
            "description": "Integración de consulta, actualización, vinculación a selección vigente y manejo de estados de inventario en la vista Canvas existente."
          },
          {
            "path": "plugin_sdd_v02-main/src/extension.ts",
            "description": "Registro e inyección de la integración del inventario de flujos en la activación del Canvas."
          }
        ],
        "failure_handling": [],
        "rejection_reason": null,
        "specification_id": "54405256-6798-4a99-a7bf-a533b7fa4d1b",
        "acceptance_checks": [
          "AC4 — Herramienta y continuidad: si el servidor no anuncia `get_sdd_flow_inventory`, la llamada indica indisponibilidad o devuelve una versión incompatible, informar que se requiere actualizar MCP-SDD y permitir reintentar. Estas condiciones no deshabilitan ni alteran requisitos, validación, specs, planes o tareas.",
          "AC5 — Cambio rápido y solo lectura: iniciar consultas para proyecto/cambio A y luego B; si A responde después de B, descartar su resultado y limpiar/mostrar solo datos de B. Con datos locales simulados para `SIN_FLUJO`, `FLUJO_UNICO`, `MULTI_FLUJO`, alias/renumeraciones, bloqueos, error, versión incompatible, identidad no coincidente y respuesta inválida, comprobar las presentaciones descritas. Al abrir o actualizar, comprobar que no se invoca ninguna operación de escritura.",
          "La consulta se vincula a la selección vigente del proyecto/cambio y al cambiar selección se eliminan los datos anteriores; una respuesta inválida no se renderiza como inventario válido.",
          "El Canvas llama únicamente al método de consulta de inventario; abrir, actualizar o reintentar nunca activa una operación de escritura, consolidación o saneamiento. Las capacidades existentes de requisitos, validación, especificaciones, planes y tareas siguen disponibles aunque el servidor no anuncie la herramienta."
        ],
        "implementation_notes": null
      },
      {
        "title": "Implementar el cliente MCP tipado del inventario de flujos",
        "status": "done",
        "task_id": "86cd481a-4d5e-4be7-9dfd-5fa298eaaaa2",
        "in_scope": [
          "Crear cliente MCP tipado de consulta get_sdd_flow_inventory con project_name y change_id opcional.",
          "Representar resultados de transporte y errores recuperables de consulta."
        ],
        "task_key": "canvas-flow-mcp-client-v4",
        "change_id": "73c59183-cd53-4aa0-831d-1a6a65710b64",
        "objective": "Añadir un cliente de solo lectura para llamar get_sdd_flow_inventory con project_name y change_id opcional, con tipos de entrada/salida de transporte y errores recuperables apropiados para que la capa de Canvas pueda manejar disponibilidad y reintentos. Limitar el cambio al cliente MCP; no presentar ni validar el inventario en esta tarea.",
        "created_at": "2026-12-16T06:11:09.857111+00:00",
        "project_id": "6e2a61bf-2277-4a14-97cd-8099d2ccb7fe",
        "updated_at": "2026-12-16T07:45:19.944366+00:00",
        "out_of_scope": [
          "Editar fuera de plugin_sdd_v02-main/.",
          "Implementar validación estructural de la respuesta, UI o lógica de selección del flujo canónico.",
          "Realizar escrituras, consolidación, persistencia, auditoría, selección/recalculo de claves, renumeración, SQL, migraciones o cambios en mcp_sdd."
        ],
        "task_plan_id": "54c272c8-a6ff-4a39-bfc8-8975e6560a2c",
        "traceability": [
          {
            "version": 4,
            "references": [
              "Alcance: cliente MCP tipado",
              "RF-01",
              "RF-05"
            ],
            "artifact_id": "54405256-6798-4a99-a7bf-a533b7fa4d1b",
            "artifact_type": "specification"
          },
          {
            "version": 2,
            "references": [
              "Alcance: solicitud project_name/change_id",
              "Contrato single-flow/v1"
            ],
            "artifact_id": "321ad6c1-dfd7-4e3d-95af-54ef9ca52e65",
            "artifact_type": "requirement"
          }
        ],
        "code_examples": [],
        "current_version": 4,
        "input_artifacts": [
          {
            "version": 4,
            "artifact_id": "54405256-6798-4a99-a7bf-a533b7fa4d1b",
            "artifact_type": "specification"
          },
          {
            "version": 2,
            "artifact_id": "321ad6c1-dfd7-4e3d-95af-54ef9ca52e65",
            "artifact_type": "requirement"
          }
        ],
        "required_skills": [],
        "expected_outputs": [
          {
            "path": "plugin_sdd_v02-main/src/mcp/sddFlowInventoryClient.ts",
            "description": "Cliente MCP tipado de solo lectura para consultar get_sdd_flow_inventory con project_name y change_id opcional."
          }
        ],
        "failure_handling": [],
        "rejection_reason": null,
        "specification_id": "54405256-6798-4a99-a7bf-a533b7fa4d1b",
        "acceptance_checks": [
          "El cliente construye la solicitud con project_name y añade change_id únicamente cuando se proporciona; la operación invocada es get_sdd_flow_inventory y no realiza ninguna operación de escritura.",
          "La respuesta de transporte y la indisponibilidad de herramienta/servicio se exponen de forma explícita a las capas llamadoras, permitiendo manejar reintentos sin alterar las llamadas MCP existentes.",
          "El cliente permanece acotado al contrato single-flow/v1 y no decide ni corrige la clasificación o el cambio canónico."
        ],
        "implementation_notes": null
      },
      {
        "title": "Validar el contrato single-flow/v1 del inventario",
        "status": "done",
        "task_id": "de56ce7a-a71c-4aed-ac55-8675b67ef138",
        "in_scope": [
          "Validación pura de forma, tipos, clasificación, identificadores, identidad de consulta y consistencia contractual.",
          "Preservar strings del servidor como valores no confiables para renderizado de texto seguro."
        ],
        "task_key": "canvas-flow-contract-validator-v4",
        "change_id": "73c59183-cd53-4aa0-831d-1a6a65710b64",
        "objective": "Implementar la validación del payload recibido frente al contrato single-flow/v1 antes de permitir que se presente como inventario válido: estructura, tipos, clasificación, identidad, UUID y consistencia entre conteo, clasificación y flujos. El validador devuelve un resultado explícito de inválido sin reparar ni inferir información.",
        "created_at": "2026-12-16T06:11:09.906280+00:00",
        "project_id": "6e2a61bf-2277-4a14-97cd-8099d2ccb7fe",
        "updated_at": "2026-12-16T07:46:52.816859+00:00",
        "out_of_scope": [
          "Editar fuera de plugin_sdd_v02-main/.",
          "Renderizar Canvas o llamar al servidor MCP.",
          "Realizar escrituras, consolidación, persistencia, auditoría, selección/recalculo de claves, renumeración, SQL, migraciones o cambios en mcp_sdd."
        ],
        "task_plan_id": "54c272c8-a6ff-4a39-bfc8-8975e6560a2c",
        "traceability": [
          {
            "version": 4,
            "references": [
              "Contrato single-flow/v1",
              "RF-01",
              "AC3"
            ],
            "artifact_id": "54405256-6798-4a99-a7bf-a533b7fa4d1b",
            "artifact_type": "specification"
          },
          {
            "version": 2,
            "references": [
              "Contrato single-flow/v1",
              "AC3"
            ],
            "artifact_id": "321ad6c1-dfd7-4e3d-95af-54ef9ca52e65",
            "artifact_type": "requirement"
          }
        ],
        "code_examples": [],
        "current_version": 4,
        "input_artifacts": [
          {
            "version": 4,
            "artifact_id": "54405256-6798-4a99-a7bf-a533b7fa4d1b",
            "artifact_type": "specification"
          },
          {
            "version": 2,
            "artifact_id": "321ad6c1-dfd7-4e3d-95af-54ef9ca52e65",
            "artifact_type": "requirement"
          }
        ],
        "required_skills": [],
        "expected_outputs": [
          {
            "path": "plugin_sdd_v02-main/src/mcp/sddFlowInventoryContract.ts",
            "description": "Tipos y validador puro para la respuesta single-flow/v1, incluyendo identidad de consulta y consistencia de inventario."
          }
        ],
        "failure_handling": [],
        "rejection_reason": null,
        "specification_id": "54405256-6798-4a99-a7bf-a533b7fa4d1b",
        "acceptance_checks": [
          "AC3 — Validación, seguridad y correspondencia: aceptar únicamente respuesta de versión compatible (`schema_version=1`) con los campos y tipos del contrato, clasificación reconocida, conteo coherente con `flows`, identificadores con formato esperado, y `project_name`/`change_id` correspondientes a la consulta. Rechazar y señalar como respuesta inválida una metadata ausente, campos requeridos ausentes, arrays con tipo incorrecto, entradas incompletas, clasificación desconocida, versión distinta, identidad de proyecto/cambio no correspondiente o inconsistencias entre conteo/clasificación/flujos; no presentar esos datos como inventario válido. Mostrar textos hostiles como `<script>...</script>` o etiquetas HTML literalmente como texto seguro: no ejecutar ni interpretar marcado, y no exponer secretos.",
          "El validador no selecciona ni infiere un cambio canónico, no cambia respuestas inconsistentes para hacerlas válidas y conserva arrays vacíos como listas válidas cuando el contrato los requiere."
        ],
        "implementation_notes": null
      }
    ],
    "Change": [
      {
        "title": "Flujo SDD unico por proyecto, consolidacion de hilos redundantes y renumeracion determinista de requisitos",
        "status": "draft",
        "change_id": "73c59183-cd53-4aa0-831d-1a6a65710b64",
        "objective": null,
        "change_key": "SDD-SINGLE-FLOW-20261214-025",
        "created_at": "2026-12-14T21:29:35.633995+00:00",
        "project_id": "6e2a61bf-2277-4a14-97cd-8099d2ccb7fe",
        "updated_at": "2026-12-14T21:29:35.633995+00:00",
        "current_version": 1
      }
    ],
    "Finding": [],
    "Project": [
      {
        "name": "plugin_sdd",
        "status": "active",
        "created_at": "2026-10-23T20:09:51.426863+00:00",
        "local_path": "/home/pedro/proyectos visual studio code/plugin_sdd",
        "project_id": "6e2a61bf-2277-4a14-97cd-8099d2ccb7fe",
        "updated_at": "2026-10-23T20:09:51.426863+00:00",
        "gitlab_repository_url": "file:///home/pedro/proyectos%20visual%20studio%20code/plugin_sdd"
      }
    ],
    "Subtask": [],
    "AuditLog": [
      {
        "tool": "create_change",
        "phase": null,
        "result": "success",
        "change_id": "73c59183-cd53-4aa0-831d-1a6a65710b64",
        "created_at": "2026-12-14T21:29:35.633995+00:00",
        "error_code": null,
        "project_id": "6e2a61bf-2277-4a14-97cd-8099d2ccb7fe",
        "artifact_id": null,
        "audit_log_id": "6afce90c-949d-4e41-8301-fa1d38e449e9",
        "payload_json": {},
        "artifact_version_id": null
      }
    ],
    "Evidence": [],
    "TaskPlan": [
      {
        "title": "Plan de implementación: inventario de flujos SDD en Canvas",
        "status": "approved",
        "plan_key": "plan-sdd-canvas-flow-inventory-v4-001",
        "change_id": "73c59183-cd53-4aa0-831d-1a6a65710b64",
        "objective": "Implementar exclusivamente en plugin_sdd_v02-main/ el cliente MCP tipado de consulta get_sdd_flow_inventory, la validación del contrato single-flow/v1 y su presentación/actualización segura en el Canvas, manteniendo el flujo de solo lectura y la continuidad de las capacidades existentes. Cubrir los criterios de aceptación AC1–AC5 de la especificación v4 mediante tareas de producto acotadas; los fixtures y tests locales serán preparados por la fase de harness y no constituyen tareas adicionales. Se excluyen backend, repositorio mcp_sdd, persistencia, consolidación, políticas Q1–Q5, auditoría, selección/recalculo de claves, SQL y migraciones.",
        "created_at": "2026-12-16T06:10:22.574410+00:00",
        "project_id": "6e2a61bf-2277-4a14-97cd-8099d2ccb7fe",
        "updated_at": "2026-12-16T06:14:10.781600+00:00",
        "task_plan_id": "54c272c8-a6ff-4a39-bfc8-8975e6560a2c",
        "metadata_json": {
          "source_specification_digest": "280b5c9d4fd8b0982bf16d8fcb18d2998a3c44a7cbd37640d1eda8fae9792b97"
        },
        "current_version": 3,
        "specification_id": "54405256-6798-4a99-a7bf-a533b7fa4d1b"
      },
      {
        "title": "Plan de implementación: flujo SDD único y saneamiento de numeración",
        "status": "superseded",
        "plan_key": "plan-sdd-single-flow-001",
        "change_id": "73c59183-cd53-4aa0-831d-1a6a65710b64",
        "objective": "Implementar el inventario y clasificación de flujos SDD por proyecto, consolidación e inactivación trazable, saneamiento de claves y referencias, resultado explícito para proyectos sin flujo y preservación de cambios en progreso, cubriendo AC-01 a AC-07. Q1–Q5 permanecen sin resolver: las tareas que dependan materialmente de esas políticas quedan condicionadas a su resolución y no fijan defaults ni presentan la migración como completada mientras haya bloqueos.",
        "created_at": "2026-12-15T23:10:58.644708+00:00",
        "project_id": "6e2a61bf-2277-4a14-97cd-8099d2ccb7fe",
        "updated_at": "2026-12-16T06:09:07.152047+00:00",
        "task_plan_id": "7ab276cc-4d0f-4f51-beaf-14c46e14c894",
        "metadata_json": {
          "superseded_reason": "Requisito v2 y spec v4 limitan el plan al Canvas y cliente. El saneamiento se trasladó a mcp_sdd.",
          "replacement_scope_spec_version": 4
        },
        "current_version": 3,
        "specification_id": "54405256-6798-4a99-a7bf-a533b7fa4d1b"
      }
    ],
    "ChangePhase": [
      {
        "phase": "tasks",
        "status": "not_started",
        "change_id": "73c59183-cd53-4aa0-831d-1a6a65710b64",
        "created_at": "2026-12-14T21:29:35.633995+00:00",
        "project_id": "6e2a61bf-2277-4a14-97cd-8099d2ccb7fe",
        "updated_at": "2026-12-14T21:29:35.633995+00:00",
        "blocking_reason": null,
        "change_phase_id": "1ab000fe-799c-4f90-a693-a3afc6b64dda",
        "current_version": 0,
        "input_artifacts": [],
        "output_artifacts": []
      },
      {
        "phase": "design",
        "status": "not_started",
        "change_id": "73c59183-cd53-4aa0-831d-1a6a65710b64",
        "created_at": "2026-12-14T21:29:35.633995+00:00",
        "project_id": "6e2a61bf-2277-4a14-97cd-8099d2ccb7fe",
        "updated_at": "2026-12-14T21:29:35.633995+00:00",
        "blocking_reason": null,
        "change_phase_id": "59767ea6-a7d9-4cd8-9472-4e33a0f2db4c",
        "current_version": 0,
        "input_artifacts": [],
        "output_artifacts": []
      },
      {
        "phase": "spec",
        "status": "not_started",
        "change_id": "73c59183-cd53-4aa0-831d-1a6a65710b64",
        "created_at": "2026-12-14T21:29:35.633995+00:00",
        "project_id": "6e2a61bf-2277-4a14-97cd-8099d2ccb7fe",
        "updated_at": "2026-12-14T21:29:35.633995+00:00",
        "blocking_reason": null,
        "change_phase_id": "68fc75ad-8524-474c-8d39-d3962f28ae11",
        "current_version": 0,
        "input_artifacts": [],
        "output_artifacts": []
      },
      {
        "phase": "apply",
        "status": "not_started",
        "change_id": "73c59183-cd53-4aa0-831d-1a6a65710b64",
        "created_at": "2026-12-14T21:29:35.633995+00:00",
        "project_id": "6e2a61bf-2277-4a14-97cd-8099d2ccb7fe",
        "updated_at": "2026-12-14T21:29:35.633995+00:00",
        "blocking_reason": null,
        "change_phase_id": "883e9ebf-4a63-491b-bf57-944610c91ff6",
        "current_version": 0,
        "input_artifacts": [],
        "output_artifacts": []
      },
      {
        "phase": "explore",
        "status": "not_started",
        "change_id": "73c59183-cd53-4aa0-831d-1a6a65710b64",
        "created_at": "2026-12-14T21:29:35.633995+00:00",
        "project_id": "6e2a61bf-2277-4a14-97cd-8099d2ccb7fe",
        "updated_at": "2026-12-14T21:29:35.633995+00:00",
        "blocking_reason": null,
        "change_phase_id": "99afd9a0-7156-42f5-8792-2797529bb951",
        "current_version": 0,
        "input_artifacts": [],
        "output_artifacts": []
      },
      {
        "phase": "archive",
        "status": "not_started",
        "change_id": "73c59183-cd53-4aa0-831d-1a6a65710b64",
        "created_at": "2026-12-14T21:29:35.633995+00:00",
        "project_id": "6e2a61bf-2277-4a14-97cd-8099d2ccb7fe",
        "updated_at": "2026-12-14T21:29:35.633995+00:00",
        "blocking_reason": null,
        "change_phase_id": "c91d7b17-2942-48e3-bb8e-738ef534775b",
        "current_version": 0,
        "input_artifacts": [],
        "output_artifacts": []
      },
      {
        "phase": "propose",
        "status": "not_started",
        "change_id": "73c59183-cd53-4aa0-831d-1a6a65710b64",
        "created_at": "2026-12-14T21:29:35.633995+00:00",
        "project_id": "6e2a61bf-2277-4a14-97cd-8099d2ccb7fe",
        "updated_at": "2026-12-14T21:29:35.633995+00:00",
        "blocking_reason": null,
        "change_phase_id": "dfb5aa37-8752-462b-9aa0-29d1098ebae7",
        "current_version": 0,
        "input_artifacts": [],
        "output_artifacts": []
      },
      {
        "phase": "verify",
        "status": "not_started",
        "change_id": "73c59183-cd53-4aa0-831d-1a6a65710b64",
        "created_at": "2026-12-14T21:29:35.633995+00:00",
        "project_id": "6e2a61bf-2277-4a14-97cd-8099d2ccb7fe",
        "updated_at": "2026-12-14T21:29:35.633995+00:00",
        "blocking_reason": null,
        "change_phase_id": "e62bdd31-a345-4bf8-ba6a-717fbb044cb2",
        "current_version": 0,
        "input_artifacts": [],
        "output_artifacts": []
      },
      {
        "phase": "init",
        "status": "not_started",
        "change_id": "73c59183-cd53-4aa0-831d-1a6a65710b64",
        "created_at": "2026-12-14T21:29:35.633995+00:00",
        "project_id": "6e2a61bf-2277-4a14-97cd-8099d2ccb7fe",
        "updated_at": "2026-12-14T21:29:35.633995+00:00",
        "blocking_reason": null,
        "change_phase_id": "ea5a5b2b-0085-46f1-bfb8-7231d4e6b063",
        "current_version": 0,
        "input_artifacts": [],
        "output_artifacts": []
      }
    ],
    "Requirement": [
      {
        "title": "Canvas SDD: consulta del flujo canónico, claves y bloqueos del proyecto",
        "change_id": "73c59183-cd53-4aa0-831d-1a6a65710b64",
        "project_id": "6e2a61bf-2277-4a14-97cd-8099d2ccb7fe",
        "description": "Objetivo. Mostrar en el Canvas de VS Code el inventario de flujos SDD, la raíz canónica, las colisiones de numeración y los bloqueos del proyecto seleccionado. Esta revisión sustituye el alcance de v1 para plugin_sdd. La consolidación, la política Q1–Q5, la persistencia, la auditoría y la renumeración corresponden exclusivamente a mcp_sdd / SDD-SINGLE-FLOW-BACKEND-001 / REQ-MCP-SINGLE-FLOW-001. La spec anterior v3 y el plan vacío plan-sdd-single-flow-001 describen el alcance previo. Revisar la spec vinculada al validar esta versión y planificar exclusivamente la interfaz y el cliente.\n\nAlcance. Solo rutas relativas dentro de plugin_sdd_v02-main/ en este workspace. Integrar cliente MCP tipado, validación de respuesta, vista y actualización en el Canvas, y pruebas locales con respuestas simuladas del contrato. No editar el repositorio hermano ni acceder a SQL, aplicar políticas de consolidación, recalcular claves o ejecutar migraciones. Se puede validar con fixtures sin backend actualizado.\n\nContrato compartido single-flow/v1. El Canvas consulta por MCP get_sdd_flow_inventory con project_name y, opcionalmente, change_id para consultar el detalle. El servidor resuelve el proyecto y limita los resultados a su ámbito. Respuesta en metadata: schema_version=1, project_name, classification (SIN_FLUJO, FLUJO_UNICO o MULTI_FLUJO), flow_count, canonical_change_id (UUID o null), snapshot_digest, flows [{change_id, change_key, status, canonical}], renumberings [{requirement_id, old_key, new_key}], blockers [{code, message, artifact_id opcional}]. Los arrays vacíos se devuelven como []. El inventario es de solo lectura y muestra el estado actual y la previsión de saneamiento. Nunca se aplican cambios al abrir o actualizar el Canvas.\n\nAceptación:\nAC1. Al abrir o actualizar un proyecto, mostrar conteo, clasificación, clave del cambio canónico cuando exista, cambios asociados y estado. Distinguir carga, cero flujos, respuesta inválida, servicio no disponible y bloqueo funcional. No seleccionar un canónico por cuenta propia.\nAC2. Para MULTI_FLUJO mostrar la previsión de claves anteriores y nuevas con su identificador, y bloqueos con acción orientativa. Para SIN_FLUJO mostrar la indicación del backend sin crear cambios. Para FLUJO_UNICO indicar el flujo canónico. Sin acciones de escritura o consolidación desde esta vista.\nAC3. Descartar respuestas tardías de otro proyecto o cambio y limpiar los datos anteriores. Mostrar los textos del servidor como texto seguro, sin exponer secretos ni interpretar HTML.\nAC4. Si el servidor aún no anuncia la herramienta o devuelve una versión incompatible, indicar que se requiere actualizar MCP-SDD y permitir reintentar. Mantener operativos los requisitos, su validación, las specs, los planes y las tareas. La herramienta es opcional para activar el harness.\nAC5. Verificar los tres estados, alias, bloqueos, error, versión incompatible y cambio rápido de selección con datos locales. Comprobar que actualizar el inventario nunca invoca operaciones de escritura.",
        "requirement_id": "321ad6c1-dfd7-4e3d-95af-54ef9ca52e65",
        "current_version": 2,
        "requirement_key": "REQ-SDD-SINGLE-FLOW-001"
      }
    ],
    "TaskContext": [],
    "EmbeddingJob": [],
    "OpenQuestion": [],
    "TestRevision": [
      {
        "digest": "f9a099d7a2cd9f600e8454ad0576934e8feaf1f5108e3b70bb15340cd6cdaa82",
        "content": {
          "mode": "script",
          "runner": "python_unittest",
          "required": true,
          "procedure": [
            "Comprobar primero que plugin_sdd_v02-main/src/mcp/sddFlowInventoryContract.ts existe; si falta, fallar la aserción.",
            "Preparar fixtures compatibles con la consulta project_name=\"plugin_sdd\", change_id=\"change-A\": SIN_FLUJO con flow_count=0, canonical_change_id=null, flows=[], renumberings=[], blockers=[]; FLUJO_UNICO con un UUID válido, flow_count=1 y canonical true marcado por respuesta; MULTI_FLUJO con dos UUID válidos y flow_count=2. Exigir que las tres sean aceptadas y no modificadas.",
            "Sobre una copia de fixture válida, probar individualmente: metadata ausente; cada campo requerido ausente; renumberings o blockers como objeto/string en vez de array; entradas incompletas de flow/renumbering/blocker; classification=\"DESCONOCIDA\"; schema_version=2; project_name y change_id no coincidentes; IDs no UUID; flow_count que no coincide; clasificación incompatible con cero/uno/múltiples flows. Exigir en cada caso resultado inválido y no exponerlo como inventario válido.",
            "Verificar invariantes: canonical_change_id=null no se completa a partir de flows, clasificación inconsistente no se corrige, y el payload de entrada no se muta.",
            "Pasar como strings de campos textuales los valores literales \"<script>alert(1)</script>\" y \"<img src=x onerror=alert(1)>\"; comprobar que siguen siendo valores de texto sin ejecución, y que metadata/arrays vacíos requeridos se aceptan como [] y no como ausencia."
          ],
          "description": "Prueba automatizada del validador puro con inventarios válidos de las tres clasificaciones y mutaciones inválidas de estructura, tipos, identidad, UUID y consistencia.",
          "execution_stage": "task",
          "expected_result": "El archivo esperado existe. Fixtures válidos single-flow/v1 se aceptan sin reparación; cada fixture inválido es rechazado explícitamente. Arrays vacíos siguen siendo arrays válidos y los strings hostiles se preservan como texto de datos sin interpretar ni ejecutar.",
          "specification_id": "54405256-6798-4a99-a7bf-a533b7fa4d1b",
          "acceptance_checks": [
            "AC3 — Validación, seguridad y correspondencia: aceptar únicamente respuesta de versión compatible (`schema_version=1`) con los campos y tipos del contrato, clasificación reconocida, conteo coherente con `flows`, identificadores con formato esperado, y `project_name`/`change_id` correspondientes a la consulta. Rechazar y señalar como respuesta inválida una metadata ausente, campos requeridos ausentes, arrays con tipo incorrecto, entradas incompletas, clasificación desconocida, versión distinta, identidad de proyecto/cambio no correspondiente o inconsistencias entre conteo/clasificación/flujos; no presentar esos datos como inventario válido. Mostrar textos hostiles como `<script>...</script>` o etiquetas HTML literalmente como texto seguro: no ejecutar ni interpretar marcado, y no exponer secretos.",
            "El validador no selecciona ni infiere un cambio canónico, no cambia respuestas inconsistentes para hacerlas válidas y conserva arrays vacíos como listas válidas cuando el contrato los requiere."
          ],
          "additional_task_ids": [],
          "automation_exception": null,
          "specification_digest": "280b5c9d4fd8b0982bf16d8fcb18d2998a3c44a7cbd37640d1eda8fae9792b97",
          "task_contract_digest": "3c0ec74bc6813b777afdf2a88a51263ce132a7a696fce3e877fa8c95158b5a7e",
          "specification_version": 4
        },
        "test_id": "ee4120c8-1f10-4526-ad2f-57a2098d3287",
        "revision": 1,
        "created_at": "2026-12-16T06:16:35.634072+00:00",
        "request_key": "plugin_sdd-73c59183-validator-test-flow-inventory-validator-structure-identity-safety-v1-r0",
        "test_revision_id": "122fb953-e1ec-40ce-863f-b749a0917092"
      },
      {
        "digest": "4f16aec53ac19d5e6dde049832c6bca8773cfbc8d75921bb9de6d08afe1745fe",
        "content": {
          "mode": "script",
          "runner": "python_unittest",
          "required": true,
          "procedure": [
            "Comprobar primero que plugin_sdd_v02-main/src/mcp/sddFlowInventoryClient.ts existe; si falta, fallar la aserción.",
            "Crear un transporte falso que registre nombre de método y objeto de argumentos. Llamar con project_name=\"plugin_sdd\" sin cambio; exigir una única invocación get_sdd_flow_inventory y argumentos exactamente {\"project_name\":\"plugin_sdd\"}, sin propiedad change_id.",
            "Repetir con project_name=\"plugin_sdd\" y change_id=\"change-B\"; exigir argumentos exactamente {\"project_name\":\"plugin_sdd\",\"change_id\":\"change-B\"}. Hacer que el transporte falso registre también todas las operaciones; exigir que no se invoque ningún método de escritura/consolidación/saneamiento.",
            "Entregar como respuesta del transporte un payload válido simulado con classification=\"MULTI_FLUJO\", canonical_change_id=null, flows=[dos flujos], y arrays renumberings/blockers vacíos; comprobar que el cliente devuelve la respuesta de transporte sin reclasificar ni inventar un cambio canónico.",
            "Simular en ejecuciones separadas un error de transporte, herramienta no anunciada y servicio indisponible; comprobar resultado/error explícito recuperable en cada uno y que no se alteran llamadas MCP ajenas al cliente."
          ],
          "description": "Prueba funcional del cliente MCP de inventario con transporte simulado: solicitud opcional, solo lectura, propagación de resultados/errores y respeto del contrato single-flow/v1.",
          "execution_stage": "task",
          "expected_result": "El archivo esperado existe; el cliente invoca exclusivamente get_sdd_flow_inventory, construye argumentos exactos con project_name y change_id solo cuando fue proporcionado, no ejecuta escrituras, expone claramente respuesta y errores recuperables, y devuelve el contenido sin decidir ni reparar clasificación/cambio canónico.",
          "specification_id": "54405256-6798-4a99-a7bf-a533b7fa4d1b",
          "acceptance_checks": [
            "El cliente construye la solicitud con project_name y añade change_id únicamente cuando se proporciona; la operación invocada es get_sdd_flow_inventory y no realiza ninguna operación de escritura.",
            "El cliente permanece acotado al contrato single-flow/v1 y no decide ni corrige la clasificación o el cambio canónico.",
            "La respuesta de transporte y la indisponibilidad de herramienta/servicio se exponen de forma explícita a las capas llamadoras, permitiendo manejar reintentos sin alterar las llamadas MCP existentes."
          ],
          "additional_task_ids": [],
          "automation_exception": null,
          "specification_digest": "280b5c9d4fd8b0982bf16d8fcb18d2998a3c44a7cbd37640d1eda8fae9792b97",
          "task_contract_digest": "f15a27554236a1d7f37d9bd66eda37104225799312c07dcfac6a7327a92b8b85",
          "specification_version": 4
        },
        "test_id": "ba2674bc-5f1f-4124-9745-2aa689768adc",
        "revision": 1,
        "created_at": "2026-12-16T06:16:35.589867+00:00",
        "request_key": "plugin_sdd-73c59183-client-test-flow-mcp-client-contract-and-readonly-v1-r0",
        "test_revision_id": "183a2c3e-134b-4e45-ab1c-08a1ec6e289d"
      },
      {
        "digest": "670eb61fd96c7b26d6b584fd3e9e8b31cb2bf1d628940be3a1797352a1603dc3",
        "content": {
          "mode": "script",
          "runner": "python_unittest",
          "required": true,
          "procedure": [
            "Comprobar primero que plugin_sdd_v02-main/src/ui/sddRequirementsView.ts y plugin_sdd_v02-main/src/extension.ts existen; si falta cualquiera, fallar la aserción.",
            "Iniciar consulta deferred para A=(project-A,change-A), cambiar selección a B=(project-B,change-B), exigir limpieza de datos anteriores y lanzar B. Resolver B primero con fixture válido y A después; exigir que solo el inventario de B permanezca visible y que la respuesta A se descarte.",
            "Para herramienta no anunciada, indisponibilidad de servicio y versión incompatible, comprobar mensaje que solicita actualizar MCP-SDD y control/acción de reintento; reintentar con respuesta válida y comprobar recuperación. En cada estado comprobar que siguen disponibles y sus funciones no cambian: requisitos, validación, especificaciones, planes y tareas.",
            "Usar fixtures locales, uno por variante: SIN_FLUJO, FLUJO_UNICO, MULTI_FLUJO, alias/renumeraciones, bloqueos, error de transporte, versión incompatible, identidad no coincidente y respuesta inválida. Comprobar las presentaciones descritas; para respuesta inválida exigir que no se muestre como inventario válido.",
            "Instrumentar el cliente MCP con un mock que registre todas las llamadas. Abrir, actualizar y reintentar la vista; exigir que la única operación invocada sea get_sdd_flow_inventory, con argumentos del proyecto/cambio seleccionado y ninguna llamada de escritura, consolidación o saneamiento."
          ],
          "description": "Prueba funcional de la integración del Canvas con selección vigente, respuestas tardías, indisponibilidad/reintento, continuidad de capacidades y operaciones de solo lectura.",
          "execution_stage": "task",
          "expected_result": "Los archivos esperados existen. Se limpian datos al cambiar selección, una respuesta tardía de A no sustituye B, los estados de fallo muestran actualización y permiten reintentar sin afectar capacidades anteriores, y la integración solo consulta get_sdd_flow_inventory.",
          "specification_id": "54405256-6798-4a99-a7bf-a533b7fa4d1b",
          "acceptance_checks": [
            "AC4 — Herramienta y continuidad: si el servidor no anuncia `get_sdd_flow_inventory`, la llamada indica indisponibilidad o devuelve una versión incompatible, informar que se requiere actualizar MCP-SDD y permitir reintentar. Estas condiciones no deshabilitan ni alteran requisitos, validación, specs, planes o tareas.",
            "AC5 — Cambio rápido y solo lectura: iniciar consultas para proyecto/cambio A y luego B; si A responde después de B, descartar su resultado y limpiar/mostrar solo datos de B. Con datos locales simulados para `SIN_FLUJO`, `FLUJO_UNICO`, `MULTI_FLUJO`, alias/renumeraciones, bloqueos, error, versión incompatible, identidad no coincidente y respuesta inválida, comprobar las presentaciones descritas. Al abrir o actualizar, comprobar que no se invoca ninguna operación de escritura.",
            "El Canvas llama únicamente al método de consulta de inventario; abrir, actualizar o reintentar nunca activa una operación de escritura, consolidación o saneamiento. Las capacidades existentes de requisitos, validación, especificaciones, planes y tareas siguen disponibles aunque el servidor no anuncie la herramienta.",
            "La consulta se vincula a la selección vigente del proyecto/cambio y al cambiar selección se eliminan los datos anteriores; una respuesta inválida no se renderiza como inventario válido."
          ],
          "additional_task_ids": [],
          "automation_exception": null,
          "specification_digest": "280b5c9d4fd8b0982bf16d8fcb18d2998a3c44a7cbd37640d1eda8fae9792b97",
          "task_contract_digest": "f6de4abf132bc4637512e0b89b46e899f04dcdbc16ea3e028a9c40b10b0fdaf7",
          "specification_version": 4
        },
        "test_id": "2f90c850-123a-46e5-aa55-63756fd2ee9e",
        "revision": 1,
        "created_at": "2026-12-16T06:16:35.671289+00:00",
        "request_key": "plugin_sdd-73c59183-integration-test-flow-inventory-canvas-integration-lifecycle-v1-r0",
        "test_revision_id": "1e178b5c-5da3-4604-b23a-dbe436422a76"
      },
      {
        "digest": "804b072ef0499e2fb7d475e3aaadf427dfde5f8696fe587083d0541522bf5595",
        "content": {
          "mode": "script",
          "runner": "python_unittest",
          "required": true,
          "procedure": [
            "Comprobar primero que plugin_sdd_v02-main/src/ui/requirementsCanvas.ts existe; si falta, fallar la aserción.",
            "Con fixture validado SIN_FLUJO (flow_count=0, canonical_change_id=null, arrays vacíos y mensaje de backend \"No hay flujos\"), comprobar el estado vacío con ese texto y sin crear/mostrar un cambio.",
            "Con fixture FLUJO_UNICO y un flujo cuyo canonical=true, comprobar conteo, clasificación, change_key, change_id y status visibles; repetir con canonical=false/canonical_change_id=null y comprobar que el Canvas no marca un canónico inferido.",
            "Con fixture MULTI_FLUJO con dos flows de estados diferentes, una previsión {requirement_id:\"req-A\",old_key:\"REQ-4\",new_key:\"REQ-2\"}, y bloqueos con y sin artifact_id, comprobar que todos los datos y orientación textual aparecen vinculados a su identificador correspondiente. Repetir con renumberings=[] y blockers=[] y comprobar ausencia visual de elementos sin error.",
            "Activar secuencialmente estados loading, invalid response, unavailable y functional blocker; comprobar que cada uno se distingue de los otros y del estado vacío.",
            "Incluir en change_key y blocker.message el literal \"<script>alert(1)</script>\"; exigir texto visible literal, ningún elemento script creado ni ejecución. Buscar en DOM controles o comandos de escritura/consolidación/saneamiento y exigir cero. Comprobar que no aparecen valores señuelo marcados como secretos en el texto visible."
          ],
          "description": "Prueba funcional automatizada de la presentación del inventario y los estados de Canvas, usando inventarios locales ya validados y comprobaciones de seguridad de texto/solo lectura.",
          "execution_stage": "task",
          "expected_result": "El archivo esperado existe y el Canvas presenta correctamente inventario, variaciones y estados diferenciados; los datos del servidor se muestran literalmente como texto seguro y no hay acciones de mutación.",
          "specification_id": "54405256-6798-4a99-a7bf-a533b7fa4d1b",
          "acceptance_checks": [
            "AC1 — Inventario y estados de Canvas: al abrir/actualizar, para una respuesta válida se muestran conteo, clasificación, clave/identidad del cambio canónico si existe, flujos asociados y estado. Distinguir visualmente carga, cero flujos, error/estructura inválida, indisponibilidad y bloqueo funcional. En `FLUJO_UNICO` señalar el flujo canónico solo si lo marca la respuesta validada; nunca inferirlo localmente.",
            "AC2 — Variantes del inventario: con `SIN_FLUJO`, `flow_count=0`, `canonical_change_id=null` y arrays vacíos, mostrar la indicación recibida del backend sin crear un cambio. Con un flujo, mostrar ese flujo canónico. Con `MULTI_FLUJO` y más de un flujo, mostrar cada flujo y su estado, cada previsión `old_key`/`new_key` ligada a `requirement_id` y cada bloqueo por código/mensaje y `artifact_id` cuando exista, con orientación de acción sin ejecutar cambios. Arrays `renumberings=[]` y `blockers=[]` se muestran como ausencia de elementos, no como error. La vista no ofrece acción de escritura o consolidación.",
            "Los mensajes, claves y demás textos procedentes del servidor se representan como texto literal seguro, nunca se interpretan como HTML; el Canvas no expone secretos ni ofrece controles para escritura, consolidación o saneamiento."
          ],
          "additional_task_ids": [],
          "automation_exception": null,
          "specification_digest": "280b5c9d4fd8b0982bf16d8fcb18d2998a3c44a7cbd37640d1eda8fae9792b97",
          "task_contract_digest": "36eaa172274ec3068827560a10e048c449b5885c972e0bee09582662894197e5",
          "specification_version": 4
        },
        "test_id": "90e14d65-23ee-424b-9cc9-238c1d665ada",
        "revision": 1,
        "created_at": "2026-12-16T06:16:35.708825+00:00",
        "request_key": "plugin_sdd-73c59183-presentation-test-flow-inventory-canvas-presentation-states-v1-r0",
        "test_revision_id": "c060a7b2-c802-4c16-b545-84b8a8f443a9"
      }
    ],
    "Specification": [
      {
        "title": "Canvas SDD: inventario de flujos, raíz canónica y bloqueos",
        "status": "approved",
        "spec_key": "SPEC-SDD-SINGLE-FLOW-001",
        "change_id": "73c59183-cd53-4aa0-831d-1a6a65710b64",
        "project_id": "6e2a61bf-2277-4a14-97cd-8099d2ccb7fe",
        "approved_at": "2026-12-15T22:35:17.572532+00:00",
        "metadata_json": {
          "requirement_ids": [
            "321ad6c1-dfd7-4e3d-95af-54ef9ca52e65"
          ]
        },
        "text_markdown": "# Especificación: Canvas SDD — inventario de flujos, raíz canónica y bloqueos\n\n## Objetivo\nMostrar en el Canvas de VS Code el inventario de flujos SDD del proyecto seleccionado, la clasificación y raíz/cambio canónico cuando exista, las previsiones de colisiones de numeración y los bloqueos comunicados por MCP-SDD. La vista es informativa y de solo lectura.\n\n## Alcance\n- Exclusivamente rutas relativas dentro de `plugin_sdd_v02-main/` en el workspace autorizado.\n- Cliente MCP tipado para consultar `get_sdd_flow_inventory`, validación de la respuesta, presentación/actualización en Canvas y pruebas locales con respuestas simuladas del contrato.\n- Solicitud con `project_name` y `change_id` opcional para detalle; el servidor resuelve el proyecto y limita los resultados a su ámbito.\n- Contrato `single-flow/v1`: `metadata` incluye `schema_version=1`, `project_name`, `classification` (`SIN_FLUJO`, `FLUJO_UNICO`, `MULTI_FLUJO`), `flow_count`, `canonical_change_id` (UUID o null), `snapshot_digest`, `flows` (`change_id`, `change_key`, `status`, `canonical`), `renumberings` (`requirement_id`, `old_key`, `new_key`) y `blockers` (`code`, `message`, `artifact_id` opcional). Los arrays ausentes no son válidos; arrays vacíos se representan como `[]`.\n- El inventario presenta estado actual y previsión de saneamiento, sin aplicar cambios al abrir ni actualizar Canvas.\n\nQuedan expresamente fuera: consolidación, políticas Q1–Q5, persistencia, auditoría, selección o recalculación de claves, renumeración, SQL/migraciones, backend y edición del repositorio hermano `mcp_sdd`. La spec/plan anterior referente a ese alcance no amplía este cambio: la planificación debe cubrir exclusivamente interfaz y cliente.\n\n## Restricciones\n- No realizar operaciones de escritura, consolidación ni mutación del inventario desde esta vista; no seleccionar por cuenta propia un flujo canónico.\n- No editar fuera de `plugin_sdd_v02-main/`, acceder a SQL, aplicar políticas de consolidación, recalcular claves ni ejecutar migraciones.\n- Tratar textos de servidor como texto no confiable: mostrarlos escapados como texto, nunca interpretarlos como HTML ni revelar secretos.\n- Ante herramienta no anunciada, indisponibilidad o versión incompatible, permitir reintento e informar el estado; mantener operativas las funciones existentes de requisitos, validación, specs, planes y tareas.\n- La capacidad es opcional para activar el harness; puede validarse con fixtures locales sin backend actualizado.\n- No se fija cantidad de tareas ni de tests finales, cardinalidad de suites o independencia entre tareas.\n\n## Requisitos funcionales\n- RF-01: Consultar el inventario para el proyecto seleccionado y, si se proporciona, el cambio solicitado; validar estructura, tipos, clasificación, identidad y consistencia del contrato antes de mostrarlo.\n- RF-02: Presentar conteo, clasificación, cambio canónico cuando exista, lista de flujos y sus claves/estados, previsiones de renumeración y bloqueos con orientación disponible.\n- RF-03: Representar diferenciadamente carga, inventario sin flujos, respuesta inválida, servicio/herramienta no disponible, versión incompatible y bloqueo funcional; ofrecer reintento ante problemas recuperables.\n- RF-04: Vincular cada resultado a la selección vigente; descartar respuestas tardías de otro proyecto/cambio y limpiar los datos anteriores al cambiar selección.\n- RF-05: Mantener la consulta de solo lectura; actualizar nunca invoca operaciones de escritura.\n- RF-06: No interferir con las capacidades existentes de requisitos, validación, especificaciones, planes y tareas cuando la herramienta sea ausente o incompatible.\n\n## Criterios de aceptación\n- AC1 — Inventario y estados de Canvas: al abrir/actualizar, para una respuesta válida se muestran conteo, clasificación, clave/identidad del cambio canónico si existe, flujos asociados y estado. Distinguir visualmente carga, cero flujos, error/estructura inválida, indisponibilidad y bloqueo funcional. En `FLUJO_UNICO` señalar el flujo canónico solo si lo marca la respuesta validada; nunca inferirlo localmente.\n- AC2 — Variantes del inventario: con `SIN_FLUJO`, `flow_count=0`, `canonical_change_id=null` y arrays vacíos, mostrar la indicación recibida del backend sin crear un cambio. Con un flujo, mostrar ese flujo canónico. Con `MULTI_FLUJO` y más de un flujo, mostrar cada flujo y su estado, cada previsión `old_key`/`new_key` ligada a `requirement_id` y cada bloqueo por código/mensaje y `artifact_id` cuando exista, con orientación de acción sin ejecutar cambios. Arrays `renumberings=[]` y `blockers=[]` se muestran como ausencia de elementos, no como error. La vista no ofrece acción de escritura o consolidación.\n- AC3 — Validación, seguridad y correspondencia: aceptar únicamente respuesta de versión compatible (`schema_version=1`) con los campos y tipos del contrato, clasificación reconocida, conteo coherente con `flows`, identificadores con formato esperado, y `project_name`/`change_id` correspondientes a la consulta. Rechazar y señalar como respuesta inválida una metadata ausente, campos requeridos ausentes, arrays con tipo incorrecto, entradas incompletas, clasificación desconocida, versión distinta, identidad de proyecto/cambio no correspondiente o inconsistencias entre conteo/clasificación/flujos; no presentar esos datos como inventario válido. Mostrar textos hostiles como `<script>...</script>` o etiquetas HTML literalmente como texto seguro: no ejecutar ni interpretar marcado, y no exponer secretos.\n- AC4 — Herramienta y continuidad: si el servidor no anuncia `get_sdd_flow_inventory`, la llamada indica indisponibilidad o devuelve una versión incompatible, informar que se requiere actualizar MCP-SDD y permitir reintentar. Estas condiciones no deshabilitan ni alteran requisitos, validación, specs, planes o tareas.\n- AC5 — Cambio rápido y solo lectura: iniciar consultas para proyecto/cambio A y luego B; si A responde después de B, descartar su resultado y limpiar/mostrar solo datos de B. Con datos locales simulados para `SIN_FLUJO`, `FLUJO_UNICO`, `MULTI_FLUJO`, alias/renumeraciones, bloqueos, error, versión incompatible, identidad no coincidente y respuesta inválida, comprobar las presentaciones descritas. Al abrir o actualizar, comprobar que no se invoca ninguna operación de escritura.\n\n## Riesgos y supuestos\n- La herramienta puede no estar disponible en versiones actuales del servidor; la interfaz debe mantener sus funciones existentes y comunicar la actualización requerida.\n- La validez funcional depende del contrato compartido `single-flow/v1`; la UI no corrige respuestas inconsistentes ni decide el flujo canónico.\n- Se asume que el servidor proporciona mensajes orientativos para bloqueos y previsiones; el cliente los presenta como texto no confiable seguro.\n- El contrato define el estado y la previsión de saneamiento, no autoriza a esta extensión a ejecutar dicho saneamiento.\n\n## Preguntas abiertas o decisiones pendientes\n- Ninguna decisión de backend/política Q1–Q5 se resuelve en esta especificación. La presentación exacta/maquetación visual puede decidirse durante el diseño, sin cambiar el contrato ni el alcance de solo lectura.",
        "current_version": 4,
        "specification_id": "54405256-6798-4a99-a7bf-a533b7fa4d1b"
      }
    ],
    "ChangeProposal": [],
    "KnowledgeChunk": [],
    "TaskDependency": [
      {
        "reason": null,
        "task_id": "07f07ff5-dd07-48e4-8e31-1a18d1fae1bd",
        "project_id": "6e2a61bf-2277-4a14-97cd-8099d2ccb7fe",
        "dependency_type": "blocks",
        "depends_on_task_id": "de56ce7a-a71c-4aed-ac55-8675b67ef138",
        "task_dependency_id": "1a222360-6be3-43d0-b997-96bfe478f5df"
      },
      {
        "reason": null,
        "task_id": "de56ce7a-a71c-4aed-ac55-8675b67ef138",
        "project_id": "6e2a61bf-2277-4a14-97cd-8099d2ccb7fe",
        "dependency_type": "blocks",
        "depends_on_task_id": "86cd481a-4d5e-4be7-9dfd-5fa298eaaaa2",
        "task_dependency_id": "4deb3625-9c40-458e-82cf-65c783146af9"
      },
      {
        "reason": null,
        "task_id": "43a93393-443b-4756-a5f2-4108550345fc",
        "project_id": "6e2a61bf-2277-4a14-97cd-8099d2ccb7fe",
        "dependency_type": "blocks",
        "depends_on_task_id": "07f07ff5-dd07-48e4-8e31-1a18d1fae1bd",
        "task_dependency_id": "9520005c-b079-4596-b0c3-5bf889bc0dde"
      }
    ],
    "TestDefinition": [
      {
        "task_id": "43a93393-443b-4756-a5f2-4108550345fc",
        "test_id": "2f90c850-123a-46e5-aa55-63756fd2ee9e",
        "test_key": "flow-inventory-canvas-integration-lifecycle-v1"
      },
      {
        "task_id": "07f07ff5-dd07-48e4-8e31-1a18d1fae1bd",
        "test_id": "90e14d65-23ee-424b-9cc9-238c1d665ada",
        "test_key": "flow-inventory-canvas-presentation-states-v1"
      },
      {
        "task_id": "86cd481a-4d5e-4be7-9dfd-5fa298eaaaa2",
        "test_id": "ba2674bc-5f1f-4124-9745-2aa689768adc",
        "test_key": "flow-mcp-client-contract-and-readonly-v1"
      },
      {
        "task_id": "de56ce7a-a71c-4aed-ac55-8675b67ef138",
        "test_id": "ee4120c8-1f10-4526-ad2f-57a2098d3287",
        "test_key": "flow-inventory-validator-structure-identity-safety-v1"
      }
    ],
    "DesignComponent": [],
    "TestPreparation": [
      {
        "owner": "45967528-6008-448b-8c73-d25b23be0362",
        "reason": null,
        "status": "prepared",
        "task_id": "86cd481a-4d5e-4be7-9dfd-5fa298eaaaa2",
        "revisions": [
          {
            "digest": "4f16aec53ac19d5e6dde049832c6bca8773cfbc8d75921bb9de6d08afe1745fe",
            "test_id": "ba2674bc-5f1f-4124-9745-2aa689768adc",
            "test_revision_id": "183a2c3e-134b-4e45-ab1c-08a1ec6e289d"
          }
        ],
        "workspace": "/home/pedro/proyectos visual studio code/plugin_sdd",
        "created_at": "2026-12-16T16:36:31.396581+00:00",
        "generation": 6,
        "lease_until": "2026-12-16T16:38:31.466820+00:00",
        "catalog_digest": "b3cefe75a15a7c8455d6f8f39ff0e9bbfb011111094807b779b0cab59a2908bd",
        "preparation_id": "032ee18a-04d9-4390-bfd0-b7ef6fdbf6f7",
        "configuration_digest": "fd5fc6c240fceef9da1346afd9255c04de8f642d1feba672f5c351e26a4efc26"
      },
      {
        "owner": "1a1aa9ba-66ff-4b7d-adc2-cf928d394b62",
        "reason": null,
        "status": "prepared",
        "task_id": "07f07ff5-dd07-48e4-8e31-1a18d1fae1bd",
        "revisions": [
          {
            "digest": "804b072ef0499e2fb7d475e3aaadf427dfde5f8696fe587083d0541522bf5595",
            "test_id": "90e14d65-23ee-424b-9cc9-238c1d665ada",
            "test_revision_id": "c060a7b2-c802-4c16-b545-84b8a8f443a9"
          }
        ],
        "workspace": "/home/pedro/proyectos visual studio code/plugin_sdd",
        "created_at": "2026-12-16T16:39:41.737154+00:00",
        "generation": 5,
        "lease_until": "2026-12-16T16:41:41.821722+00:00",
        "catalog_digest": "e869a9162cb7c3e27e79e98647f2ad0a5380e3f450c88e8be60ac0d43d22a296",
        "preparation_id": "03a60e2e-c510-48dc-8b1d-99b68323881e",
        "configuration_digest": "fd5fc6c240fceef9da1346afd9255c04de8f642d1feba672f5c351e26a4efc26"
      },
      {
        "owner": "44c3b252-ec08-4e69-9777-22126fefd3ad",
        "reason": null,
        "status": "prepared",
        "task_id": "de56ce7a-a71c-4aed-ac55-8675b67ef138",
        "revisions": [
          {
            "digest": "f9a099d7a2cd9f600e8454ad0576934e8feaf1f5108e3b70bb15340cd6cdaa82",
            "test_id": "ee4120c8-1f10-4526-ad2f-57a2098d3287",
            "test_revision_id": "122fb953-e1ec-40ce-863f-b749a0917092"
          }
        ],
        "workspace": "/home/pedro/proyectos visual studio code/plugin_sdd",
        "created_at": "2026-12-16T06:18:26.195798+00:00",
        "generation": 1,
        "lease_until": "2026-12-16T06:22:27.203029+00:00",
        "catalog_digest": "9472c0ccc42c1b90fa7d7f3ef212bb99d98b160894ba51d80d4e3657d4d6e8d8",
        "preparation_id": "0dfbea65-c611-412b-b84f-0cbf14d269a3",
        "configuration_digest": "72124308f229b96c69ca5b96bb98305ffb293d44b120094e0a60877c67791359"
      },
      {
        "owner": "c0caae8b-b40d-4d73-89d6-e5ef49a16fd6",
        "reason": null,
        "status": "prepared",
        "task_id": "86cd481a-4d5e-4be7-9dfd-5fa298eaaaa2",
        "revisions": [
          {
            "digest": "4f16aec53ac19d5e6dde049832c6bca8773cfbc8d75921bb9de6d08afe1745fe",
            "test_id": "ba2674bc-5f1f-4124-9745-2aa689768adc",
            "test_revision_id": "183a2c3e-134b-4e45-ab1c-08a1ec6e289d"
          }
        ],
        "workspace": "/home/pedro/proyectos visual studio code/plugin_sdd",
        "created_at": "2026-12-16T07:15:08.016951+00:00",
        "generation": 2,
        "lease_until": "2026-12-16T07:17:39.121651+00:00",
        "catalog_digest": "b3cefe75a15a7c8455d6f8f39ff0e9bbfb011111094807b779b0cab59a2908bd",
        "preparation_id": "187e42ca-009c-453b-90b5-86e2e6d58e68",
        "configuration_digest": "56e3293c084cce90cca0b3d26260c1fe621db85391a41019cfe36afa7dacaedd"
      },
      {
        "owner": "3098d104-573e-4637-999e-9f45e5820586",
        "reason": null,
        "status": "prepared",
        "task_id": "86cd481a-4d5e-4be7-9dfd-5fa298eaaaa2",
        "revisions": [
          {
            "digest": "4f16aec53ac19d5e6dde049832c6bca8773cfbc8d75921bb9de6d08afe1745fe",
            "test_id": "ba2674bc-5f1f-4124-9745-2aa689768adc",
            "test_revision_id": "183a2c3e-134b-4e45-ab1c-08a1ec6e289d"
          }
        ],
        "workspace": "/home/pedro/proyectos visual studio code/plugin_sdd",
        "created_at": "2026-12-16T06:17:13.270175+00:00",
        "generation": 1,
        "lease_until": "2026-12-16T06:20:14.305965+00:00",
        "catalog_digest": "b3cefe75a15a7c8455d6f8f39ff0e9bbfb011111094807b779b0cab59a2908bd",
        "preparation_id": "2bc959e5-53c6-4dd4-b75f-b876302d2ded",
        "configuration_digest": "72124308f229b96c69ca5b96bb98305ffb293d44b120094e0a60877c67791359"
      },
      {
        "owner": "e9b8f29c-a8b4-4511-ae0f-347b8d14fece",
        "reason": "TEST_RUNNER_INVALID_OR_INCONCLUSIVE: tests_run=5, failures=5, errors=8, skipped=0, expected_failures=0, unexpected_successes=0",
        "status": "blocked",
        "task_id": "43a93393-443b-4756-a5f2-4108550345fc",
        "revisions": [
          {
            "digest": "670eb61fd96c7b26d6b584fd3e9e8b31cb2bf1d628940be3a1797352a1603dc3",
            "test_id": "2f90c850-123a-46e5-aa55-63756fd2ee9e",
            "test_revision_id": "1e178b5c-5da3-4604-b23a-dbe436422a76"
          }
        ],
        "workspace": "/home/pedro/proyectos visual studio code/plugin_sdd",
        "created_at": "2026-12-16T07:32:29.789136+00:00",
        "generation": 3,
        "lease_until": "2026-12-16T07:36:00.990470+00:00",
        "catalog_digest": "51ef28e3504a8b681664a120d35b592ce52aa84a22ab961b7da8e51356ca857b",
        "preparation_id": "38a977da-b4ed-4cf8-86f0-51dad4c26b1b",
        "configuration_digest": "3fe1a2935176f3ef11944435f0248c59f80ce9152c3bea21e30fef6bbece6f86"
      },
      {
        "owner": "3a38f1a6-b7eb-4815-ba74-c83c3c5e09c3",
        "reason": null,
        "status": "prepared",
        "task_id": "de56ce7a-a71c-4aed-ac55-8675b67ef138",
        "revisions": [
          {
            "digest": "f9a099d7a2cd9f600e8454ad0576934e8feaf1f5108e3b70bb15340cd6cdaa82",
            "test_id": "ee4120c8-1f10-4526-ad2f-57a2098d3287",
            "test_revision_id": "122fb953-e1ec-40ce-863f-b749a0917092"
          }
        ],
        "workspace": "/home/pedro/proyectos visual studio code/plugin_sdd",
        "created_at": "2026-12-16T07:30:21.352043+00:00",
        "generation": 4,
        "lease_until": "2026-12-16T07:33:22.429189+00:00",
        "catalog_digest": "9472c0ccc42c1b90fa7d7f3ef212bb99d98b160894ba51d80d4e3657d4d6e8d8",
        "preparation_id": "3a35b6cd-bb7a-478e-a286-ee655455ad64",
        "configuration_digest": "3fe1a2935176f3ef11944435f0248c59f80ce9152c3bea21e30fef6bbece6f86"
      },
      {
        "owner": "525ca9c7-569c-4112-b03b-5e8472a06e82",
        "reason": null,
        "status": "prepared",
        "task_id": "86cd481a-4d5e-4be7-9dfd-5fa298eaaaa2",
        "revisions": [
          {
            "digest": "4f16aec53ac19d5e6dde049832c6bca8773cfbc8d75921bb9de6d08afe1745fe",
            "test_id": "ba2674bc-5f1f-4124-9745-2aa689768adc",
            "test_revision_id": "183a2c3e-134b-4e45-ab1c-08a1ec6e289d"
          }
        ],
        "workspace": "/home/pedro/proyectos visual studio code/plugin_sdd",
        "created_at": "2026-12-16T07:29:52.812458+00:00",
        "generation": 4,
        "lease_until": "2026-12-16T07:31:52.865805+00:00",
        "catalog_digest": "b3cefe75a15a7c8455d6f8f39ff0e9bbfb011111094807b779b0cab59a2908bd",
        "preparation_id": "4a13b054-f2ee-48fc-9f99-ce8b2b8575f4",
        "configuration_digest": "3fe1a2935176f3ef11944435f0248c59f80ce9152c3bea21e30fef6bbece6f86"
      },
      {
        "owner": "cf160c99-f585-4308-accf-fd69e8a206eb",
        "reason": null,
        "status": "prepared",
        "task_id": "de56ce7a-a71c-4aed-ac55-8675b67ef138",
        "revisions": [
          {
            "digest": "f9a099d7a2cd9f600e8454ad0576934e8feaf1f5108e3b70bb15340cd6cdaa82",
            "test_id": "ee4120c8-1f10-4526-ad2f-57a2098d3287",
            "test_revision_id": "122fb953-e1ec-40ce-863f-b749a0917092"
          }
        ],
        "workspace": "/home/pedro/proyectos visual studio code/plugin_sdd",
        "created_at": "2026-12-16T16:48:42.198080+00:00",
        "generation": 7,
        "lease_until": "2026-12-16T16:50:42.261317+00:00",
        "catalog_digest": "9472c0ccc42c1b90fa7d7f3ef212bb99d98b160894ba51d80d4e3657d4d6e8d8",
        "preparation_id": "52fa361a-30aa-4162-b25a-8ac8b2019e7a",
        "configuration_digest": "940ab337126c6e092fee42ce2f6ca1db109b92893aa78b0b9680ba62480445f9"
      },
      {
        "owner": "778736a7-6945-45d4-b5cf-59c01a0228d1",
        "reason": null,
        "status": "prepared",
        "task_id": "86cd481a-4d5e-4be7-9dfd-5fa298eaaaa2",
        "revisions": [
          {
            "digest": "4f16aec53ac19d5e6dde049832c6bca8773cfbc8d75921bb9de6d08afe1745fe",
            "test_id": "ba2674bc-5f1f-4124-9745-2aa689768adc",
            "test_revision_id": "183a2c3e-134b-4e45-ab1c-08a1ec6e289d"
          }
        ],
        "workspace": "/home/pedro/proyectos visual studio code/plugin_sdd",
        "created_at": "2026-12-16T16:53:20.611529+00:00",
        "generation": 8,
        "lease_until": "2026-12-16T16:55:20.676805+00:00",
        "catalog_digest": "b3cefe75a15a7c8455d6f8f39ff0e9bbfb011111094807b779b0cab59a2908bd",
        "preparation_id": "5a461477-290b-4b40-9231-6809022a6a34",
        "configuration_digest": "502aca3259c10866e3bd998e0ac4f046dddbde2e50d1f8eebdb21a53afc156a1"
      },
      {
        "owner": "59ed0e1d-5b99-4750-8646-751f393ae2b0",
        "reason": null,
        "status": "prepared",
        "task_id": "07f07ff5-dd07-48e4-8e31-1a18d1fae1bd",
        "revisions": [
          {
            "digest": "804b072ef0499e2fb7d475e3aaadf427dfde5f8696fe587083d0541522bf5595",
            "test_id": "90e14d65-23ee-424b-9cc9-238c1d665ada",
            "test_revision_id": "c060a7b2-c802-4c16-b545-84b8a8f443a9"
          }
        ],
        "workspace": "/home/pedro/proyectos visual studio code/plugin_sdd",
        "created_at": "2026-12-16T07:31:37.887444+00:00",
        "generation": 3,
        "lease_until": "2026-12-16T07:34:08.979743+00:00",
        "catalog_digest": "e869a9162cb7c3e27e79e98647f2ad0a5380e3f450c88e8be60ac0d43d22a296",
        "preparation_id": "68456dd2-cfa2-4a54-8343-5ca9091d9d45",
        "configuration_digest": "3fe1a2935176f3ef11944435f0248c59f80ce9152c3bea21e30fef6bbece6f86"
      },
      {
        "owner": "14cdab8f-1e88-4b01-8b0f-af352e279efa",
        "reason": null,
        "status": "prepared",
        "task_id": "de56ce7a-a71c-4aed-ac55-8675b67ef138",
        "revisions": [
          {
            "digest": "f9a099d7a2cd9f600e8454ad0576934e8feaf1f5108e3b70bb15340cd6cdaa82",
            "test_id": "ee4120c8-1f10-4526-ad2f-57a2098d3287",
            "test_revision_id": "122fb953-e1ec-40ce-863f-b749a0917092"
          }
        ],
        "workspace": "/home/pedro/proyectos visual studio code/plugin_sdd",
        "created_at": "2026-12-16T07:38:54.992860+00:00",
        "generation": 5,
        "lease_until": "2026-12-16T07:42:26.126820+00:00",
        "catalog_digest": "9472c0ccc42c1b90fa7d7f3ef212bb99d98b160894ba51d80d4e3657d4d6e8d8",
        "preparation_id": "6e884011-b93b-4083-b89d-ca0190400fea",
        "configuration_digest": "88e758ad4b04f0e7fc3ab8064d7de7a806bee0ba66d34673989d1648a24706dd"
      },
      {
        "owner": "7ae71609-688d-438f-9cad-fcfa043ccdb3",
        "reason": null,
        "status": "prepared",
        "task_id": "07f07ff5-dd07-48e4-8e31-1a18d1fae1bd",
        "revisions": [
          {
            "digest": "804b072ef0499e2fb7d475e3aaadf427dfde5f8696fe587083d0541522bf5595",
            "test_id": "90e14d65-23ee-424b-9cc9-238c1d665ada",
            "test_revision_id": "c060a7b2-c802-4c16-b545-84b8a8f443a9"
          }
        ],
        "workspace": "/home/pedro/proyectos visual studio code/plugin_sdd",
        "created_at": "2026-12-16T07:40:30.448143+00:00",
        "generation": 4,
        "lease_until": "2026-12-16T07:43:31.741524+00:00",
        "catalog_digest": "e869a9162cb7c3e27e79e98647f2ad0a5380e3f450c88e8be60ac0d43d22a296",
        "preparation_id": "720c6da2-7436-4452-84bb-ca76b5537431",
        "configuration_digest": "88e758ad4b04f0e7fc3ab8064d7de7a806bee0ba66d34673989d1648a24706dd"
      },
      {
        "owner": "e64f6135-add5-4fba-9210-8654cd8e9876",
        "reason": "TEST_RUNNER_INVALID_OR_INCONCLUSIVE: tests_run=1, failures=0, errors=1, skipped=0, expected_failures=0, unexpected_successes=0",
        "status": "blocked",
        "task_id": "43a93393-443b-4756-a5f2-4108550345fc",
        "revisions": [
          {
            "digest": "670eb61fd96c7b26d6b584fd3e9e8b31cb2bf1d628940be3a1797352a1603dc3",
            "test_id": "2f90c850-123a-46e5-aa55-63756fd2ee9e",
            "test_revision_id": "1e178b5c-5da3-4604-b23a-dbe436422a76"
          }
        ],
        "workspace": "/home/pedro/proyectos visual studio code/plugin_sdd",
        "created_at": "2026-12-16T07:54:50.443360+00:00",
        "generation": 6,
        "lease_until": "2026-12-16T07:57:51.573532+00:00",
        "catalog_digest": "51ef28e3504a8b681664a120d35b592ce52aa84a22ab961b7da8e51356ca857b",
        "preparation_id": "72dc7798-72a5-4cd6-bd8a-1ef88821a7c6",
        "configuration_digest": "88e758ad4b04f0e7fc3ab8064d7de7a806bee0ba66d34673989d1648a24706dd"
      },
      {
        "owner": "6766ccad-2ce1-4974-af58-89b8f9b17637",
        "reason": "phase=preparation status=inconclusive receipt=3bce3abe-9265-45e5-aebd-4ac5696ebbb7 check=test_1e178b5c5da34604b23adbe436422a76 session=9f4f9bc3-81eb-4eca-96fc-4b4d78d31c46 43a93393-443b-4756-a5f2-4108550345fc/4/test_1e178b5c5da34604b23adbe436422a76.py\", line 20, in calls_for\n    return [call for call in frame[\"calls\"] if call.get(\"method\") == method]\n                             ~~~~~^^^^^^^^^\nTypeError: list indices must be integers or slices, not str\n\ntest_supported_inventory_states_are_rendered_and_invalid_data_is_not_valid (sdd_test.CanvasInventoryIntegrationTests.test_supported_inventory_states_are_rendere\n        ^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^\n  File \"/workspace/tests/sdd/43a93393-443b-4756-a5f2-4108550345fc/4/test_1e178b5c5da34604b23adbe436422a76.py\", li",
        "status": "blocked",
        "task_id": "43a93393-443b-4756-a5f2-4108550345fc",
        "revisions": [
          {
            "digest": "670eb61fd96c7b26d6b584fd3e9e8b31cb2bf1d628940be3a1797352a1603dc3",
            "test_id": "2f90c850-123a-46e5-aa55-63756fd2ee9e",
            "test_revision_id": "1e178b5c-5da3-4604-b23a-dbe436422a76"
          }
        ],
        "workspace": "/home/pedro/proyectos visual studio code/plugin_sdd",
        "created_at": "2026-12-16T07:41:40.497046+00:00",
        "generation": 4,
        "lease_until": "2026-12-16T07:44:41.572019+00:00",
        "catalog_digest": "51ef28e3504a8b681664a120d35b592ce52aa84a22ab961b7da8e51356ca857b",
        "preparation_id": "8c75b32c-a6f7-489c-9d60-fd2517dd8ba3",
        "configuration_digest": "88e758ad4b04f0e7fc3ab8064d7de7a806bee0ba66d34673989d1648a24706dd"
      },
      {
        "owner": "1394aef0-7999-4526-9d17-2bba17ac9cec",
        "reason": null,
        "status": "prepared",
        "task_id": "de56ce7a-a71c-4aed-ac55-8675b67ef138",
        "revisions": [
          {
            "digest": "f9a099d7a2cd9f600e8454ad0576934e8feaf1f5108e3b70bb15340cd6cdaa82",
            "test_id": "ee4120c8-1f10-4526-ad2f-57a2098d3287",
            "test_revision_id": "122fb953-e1ec-40ce-863f-b749a0917092"
          }
        ],
        "workspace": "/home/pedro/proyectos visual studio code/plugin_sdd",
        "created_at": "2026-12-16T16:53:27.743972+00:00",
        "generation": 8,
        "lease_until": "2026-12-16T16:55:27.812202+00:00",
        "catalog_digest": "9472c0ccc42c1b90fa7d7f3ef212bb99d98b160894ba51d80d4e3657d4d6e8d8",
        "preparation_id": "99ec60ae-d58e-4a44-9c8e-eb4f40146666",
        "configuration_digest": "502aca3259c10866e3bd998e0ac4f046dddbde2e50d1f8eebdb21a53afc156a1"
      },
      {
        "owner": "bbf93afb-f757-4721-9c5d-811a4d7bfb7c",
        "reason": null,
        "status": "prepared",
        "task_id": "07f07ff5-dd07-48e4-8e31-1a18d1fae1bd",
        "revisions": [
          {
            "digest": "804b072ef0499e2fb7d475e3aaadf427dfde5f8696fe587083d0541522bf5595",
            "test_id": "90e14d65-23ee-424b-9cc9-238c1d665ada",
            "test_revision_id": "c060a7b2-c802-4c16-b545-84b8a8f443a9"
          }
        ],
        "workspace": "/home/pedro/proyectos visual studio code/plugin_sdd",
        "created_at": "2026-12-16T07:24:13.385600+00:00",
        "generation": 2,
        "lease_until": "2026-12-16T07:27:14.554834+00:00",
        "catalog_digest": "e869a9162cb7c3e27e79e98647f2ad0a5380e3f450c88e8be60ac0d43d22a296",
        "preparation_id": "9c285ad8-dbae-49a6-bb22-1b61a5a6638d",
        "configuration_digest": "d3c275d4a98cfaf5d1342388e8d4cbb0d1b0ff1eafb3a9d7bab99183bdbb03c1"
      },
      {
        "owner": "3c4dbaf1-8e98-4bff-b005-53efb409137b",
        "reason": "EXPIRED_TEST_PREPARATION",
        "status": "blocked",
        "task_id": "de56ce7a-a71c-4aed-ac55-8675b67ef138",
        "revisions": [
          {
            "digest": "f9a099d7a2cd9f600e8454ad0576934e8feaf1f5108e3b70bb15340cd6cdaa82",
            "test_id": "ee4120c8-1f10-4526-ad2f-57a2098d3287",
            "test_revision_id": "122fb953-e1ec-40ce-863f-b749a0917092"
          }
        ],
        "workspace": "/home/pedro/proyectos visual studio code/plugin_sdd",
        "created_at": "2026-12-16T07:15:59.701082+00:00",
        "generation": 2,
        "lease_until": "2026-12-16T07:19:30.829226+00:00",
        "catalog_digest": "9472c0ccc42c1b90fa7d7f3ef212bb99d98b160894ba51d80d4e3657d4d6e8d8",
        "preparation_id": "9c2cf5b8-a063-4934-9e37-1f24516858a0",
        "configuration_digest": "56e3293c084cce90cca0b3d26260c1fe621db85391a41019cfe36afa7dacaedd"
      },
      {
        "owner": "05ef236a-c521-499e-95d4-17ac56d8de0b",
        "reason": "TEST_RUNNER_INVALID_OR_INCONCLUSIVE: tests_run=2, failures=0, errors=4, skipped=0, expected_failures=0, unexpected_successes=0",
        "status": "blocked",
        "task_id": "43a93393-443b-4756-a5f2-4108550345fc",
        "revisions": [
          {
            "digest": "670eb61fd96c7b26d6b584fd3e9e8b31cb2bf1d628940be3a1797352a1603dc3",
            "test_id": "2f90c850-123a-46e5-aa55-63756fd2ee9e",
            "test_revision_id": "1e178b5c-5da3-4604-b23a-dbe436422a76"
          }
        ],
        "workspace": "/home/pedro/proyectos visual studio code/plugin_sdd",
        "created_at": "2026-12-16T07:25:39.577418+00:00",
        "generation": 2,
        "lease_until": "2026-12-16T07:28:10.711109+00:00",
        "catalog_digest": "51ef28e3504a8b681664a120d35b592ce52aa84a22ab961b7da8e51356ca857b",
        "preparation_id": "9fe436a9-31ad-4c2a-9c94-fcaa4a166bd6",
        "configuration_digest": "d3c275d4a98cfaf5d1342388e8d4cbb0d1b0ff1eafb3a9d7bab99183bdbb03c1"
      },
      {
        "owner": "6eee0ed8-43b4-4ed7-b6f5-44af99b82c17",
        "reason": "Entrega incompleta después de 5 reintentos. Faltan 1 revisiones: 1e178b5c-5da3-4604-b23a-dbe436422a76. Bloqueado: no entregué `1e178b5c-5da3-4604-b23a-dbe436422a76`. Falta una API observable del Canvas compatible con el adaptador; el snapshot solo expone `SddRequirementsView`, cuyo constructor necesita un cliente MCP y no devuelve el estado consultado. Sin esa API —o sin capacidad de inyectar un mock y leer el Webview— cualquier artefacto afirmaría cobertura que no puede verificar.",
        "status": "blocked",
        "task_id": "43a93393-443b-4756-a5f2-4108550345fc",
        "revisions": [
          {
            "digest": "670eb61fd96c7b26d6b584fd3e9e8b31cb2bf1d628940be3a1797352a1603dc3",
            "test_id": "2f90c850-123a-46e5-aa55-63756fd2ee9e",
            "test_revision_id": "1e178b5c-5da3-4604-b23a-dbe436422a76"
          }
        ],
        "workspace": "/home/pedro/proyectos visual studio code/plugin_sdd",
        "created_at": "2026-12-16T06:23:33.147790+00:00",
        "generation": 1,
        "lease_until": "2026-12-16T06:28:34.123979+00:00",
        "catalog_digest": "51ef28e3504a8b681664a120d35b592ce52aa84a22ab961b7da8e51356ca857b",
        "preparation_id": "c0528f8a-a21a-4d37-8101-fcc7fef0e6e7",
        "configuration_digest": "72124308f229b96c69ca5b96bb98305ffb293d44b120094e0a60877c67791359"
      },
      {
        "owner": "30e89b7b-18bf-48c6-b7d1-1748a265b505",
        "reason": null,
        "status": "prepared",
        "task_id": "de56ce7a-a71c-4aed-ac55-8675b67ef138",
        "revisions": [
          {
            "digest": "f9a099d7a2cd9f600e8454ad0576934e8feaf1f5108e3b70bb15340cd6cdaa82",
            "test_id": "ee4120c8-1f10-4526-ad2f-57a2098d3287",
            "test_revision_id": "122fb953-e1ec-40ce-863f-b749a0917092"
          }
        ],
        "workspace": "/home/pedro/proyectos visual studio code/plugin_sdd",
        "created_at": "2026-12-16T16:36:38.675123+00:00",
        "generation": 6,
        "lease_until": "2026-12-16T16:38:38.755567+00:00",
        "catalog_digest": "9472c0ccc42c1b90fa7d7f3ef212bb99d98b160894ba51d80d4e3657d4d6e8d8",
        "preparation_id": "c47249f1-08ed-446d-9683-b522a9e031fa",
        "configuration_digest": "fd5fc6c240fceef9da1346afd9255c04de8f642d1feba672f5c351e26a4efc26"
      },
      {
        "owner": "68c2cad8-a7ea-4300-87ea-c7a372f65e9a",
        "reason": null,
        "status": "prepared",
        "task_id": "43a93393-443b-4756-a5f2-4108550345fc",
        "revisions": [
          {
            "digest": "670eb61fd96c7b26d6b584fd3e9e8b31cb2bf1d628940be3a1797352a1603dc3",
            "test_id": "2f90c850-123a-46e5-aa55-63756fd2ee9e",
            "test_revision_id": "1e178b5c-5da3-4604-b23a-dbe436422a76"
          }
        ],
        "workspace": "/home/pedro/proyectos visual studio code/plugin_sdd",
        "created_at": "2026-12-16T07:43:08.004762+00:00",
        "generation": 5,
        "lease_until": "2026-12-16T07:46:08.999730+00:00",
        "catalog_digest": "51ef28e3504a8b681664a120d35b592ce52aa84a22ab961b7da8e51356ca857b",
        "preparation_id": "c883b9c2-7caf-404c-b6a9-2960579c5c78",
        "configuration_digest": "88e758ad4b04f0e7fc3ab8064d7de7a806bee0ba66d34673989d1648a24706dd"
      },
      {
        "owner": "534ea74c-9e97-4d2f-8195-045a27015c09",
        "reason": null,
        "status": "prepared",
        "task_id": "43a93393-443b-4756-a5f2-4108550345fc",
        "revisions": [
          {
            "digest": "670eb61fd96c7b26d6b584fd3e9e8b31cb2bf1d628940be3a1797352a1603dc3",
            "test_id": "2f90c850-123a-46e5-aa55-63756fd2ee9e",
            "test_revision_id": "1e178b5c-5da3-4604-b23a-dbe436422a76"
          }
        ],
        "workspace": "/home/pedro/proyectos visual studio code/plugin_sdd",
        "created_at": "2026-12-16T16:37:04.890757+00:00",
        "generation": 7,
        "lease_until": "2026-12-16T16:41:36.075494+00:00",
        "catalog_digest": "51ef28e3504a8b681664a120d35b592ce52aa84a22ab961b7da8e51356ca857b",
        "preparation_id": "c99b6a86-9fab-4c10-9fdd-4645cd3a62a7",
        "configuration_digest": "fd5fc6c240fceef9da1346afd9255c04de8f642d1feba672f5c351e26a4efc26"
      },
      {
        "owner": "4c023db8-1bf1-457b-8452-6927ed873475",
        "reason": null,
        "status": "prepared",
        "task_id": "07f07ff5-dd07-48e4-8e31-1a18d1fae1bd",
        "revisions": [
          {
            "digest": "804b072ef0499e2fb7d475e3aaadf427dfde5f8696fe587083d0541522bf5595",
            "test_id": "90e14d65-23ee-424b-9cc9-238c1d665ada",
            "test_revision_id": "c060a7b2-c802-4c16-b545-84b8a8f443a9"
          }
        ],
        "workspace": "/home/pedro/proyectos visual studio code/plugin_sdd",
        "created_at": "2026-12-16T06:20:45.727620+00:00",
        "generation": 1,
        "lease_until": "2026-12-16T06:25:16.736674+00:00",
        "catalog_digest": "e869a9162cb7c3e27e79e98647f2ad0a5380e3f450c88e8be60ac0d43d22a296",
        "preparation_id": "ccf2b097-46ee-4722-bf82-3056bf1d6776",
        "configuration_digest": "72124308f229b96c69ca5b96bb98305ffb293d44b120094e0a60877c67791359"
      },
      {
        "owner": "ec0a1003-6850-4026-b8a6-d619f8b3d4f6",
        "reason": null,
        "status": "prepared",
        "task_id": "43a93393-443b-4756-a5f2-4108550345fc",
        "revisions": [
          {
            "digest": "670eb61fd96c7b26d6b584fd3e9e8b31cb2bf1d628940be3a1797352a1603dc3",
            "test_id": "2f90c850-123a-46e5-aa55-63756fd2ee9e",
            "test_revision_id": "1e178b5c-5da3-4604-b23a-dbe436422a76"
          }
        ],
        "workspace": "/home/pedro/proyectos visual studio code/plugin_sdd",
        "created_at": "2026-12-16T16:54:15.806832+00:00",
        "generation": 9,
        "lease_until": "2026-12-16T16:56:46.980121+00:00",
        "catalog_digest": "51ef28e3504a8b681664a120d35b592ce52aa84a22ab961b7da8e51356ca857b",
        "preparation_id": "cfdc5c08-59e4-4d9a-acf5-b391a93a5867",
        "configuration_digest": "502aca3259c10866e3bd998e0ac4f046dddbde2e50d1f8eebdb21a53afc156a1"
      },
      {
        "owner": "3e4a62ea-e795-4c33-9642-d78e6f74a3dc",
        "reason": null,
        "status": "prepared",
        "task_id": "07f07ff5-dd07-48e4-8e31-1a18d1fae1bd",
        "revisions": [
          {
            "digest": "804b072ef0499e2fb7d475e3aaadf427dfde5f8696fe587083d0541522bf5595",
            "test_id": "90e14d65-23ee-424b-9cc9-238c1d665ada",
            "test_revision_id": "c060a7b2-c802-4c16-b545-84b8a8f443a9"
          }
        ],
        "workspace": "/home/pedro/proyectos visual studio code/plugin_sdd",
        "created_at": "2026-12-16T16:53:53.849985+00:00",
        "generation": 7,
        "lease_until": "2026-12-16T16:55:53.912720+00:00",
        "catalog_digest": "e869a9162cb7c3e27e79e98647f2ad0a5380e3f450c88e8be60ac0d43d22a296",
        "preparation_id": "d59495f3-8082-4d80-9939-a7a1ea186270",
        "configuration_digest": "502aca3259c10866e3bd998e0ac4f046dddbde2e50d1f8eebdb21a53afc156a1"
      },
      {
        "owner": "fd0773bd-8cdd-4fb8-9ab8-d0032fa1352c",
        "reason": null,
        "status": "prepared",
        "task_id": "86cd481a-4d5e-4be7-9dfd-5fa298eaaaa2",
        "revisions": [
          {
            "digest": "4f16aec53ac19d5e6dde049832c6bca8773cfbc8d75921bb9de6d08afe1745fe",
            "test_id": "ba2674bc-5f1f-4124-9745-2aa689768adc",
            "test_revision_id": "183a2c3e-134b-4e45-ab1c-08a1ec6e289d"
          }
        ],
        "workspace": "/home/pedro/proyectos visual studio code/plugin_sdd",
        "created_at": "2026-12-16T07:37:55.153797+00:00",
        "generation": 5,
        "lease_until": "2026-12-16T07:40:26.279716+00:00",
        "catalog_digest": "b3cefe75a15a7c8455d6f8f39ff0e9bbfb011111094807b779b0cab59a2908bd",
        "preparation_id": "d776d268-ed08-4ca1-a7d4-313f68478ac6",
        "configuration_digest": "88e758ad4b04f0e7fc3ab8064d7de7a806bee0ba66d34673989d1648a24706dd"
      },
      {
        "owner": "7709e12a-6b3c-41b2-b88b-8a45bf77afe2",
        "reason": null,
        "status": "prepared",
        "task_id": "86cd481a-4d5e-4be7-9dfd-5fa298eaaaa2",
        "revisions": [
          {
            "digest": "4f16aec53ac19d5e6dde049832c6bca8773cfbc8d75921bb9de6d08afe1745fe",
            "test_id": "ba2674bc-5f1f-4124-9745-2aa689768adc",
            "test_revision_id": "183a2c3e-134b-4e45-ab1c-08a1ec6e289d"
          }
        ],
        "workspace": "/home/pedro/proyectos visual studio code/plugin_sdd",
        "created_at": "2026-12-16T07:22:16.053013+00:00",
        "generation": 3,
        "lease_until": "2026-12-16T07:24:16.105792+00:00",
        "catalog_digest": "b3cefe75a15a7c8455d6f8f39ff0e9bbfb011111094807b779b0cab59a2908bd",
        "preparation_id": "db0fc020-6ed9-4d99-b22b-230cf160f086",
        "configuration_digest": "d3c275d4a98cfaf5d1342388e8d4cbb0d1b0ff1eafb3a9d7bab99183bdbb03c1"
      },
      {
        "owner": "a923d93b-1632-405e-add0-8495277d1013",
        "reason": "Completed task must pass revalidation on the new host",
        "status": "blocked",
        "task_id": "07f07ff5-dd07-48e4-8e31-1a18d1fae1bd",
        "revisions": [
          {
            "digest": "804b072ef0499e2fb7d475e3aaadf427dfde5f8696fe587083d0541522bf5595",
            "test_id": "90e14d65-23ee-424b-9cc9-238c1d665ada",
            "test_revision_id": "c060a7b2-c802-4c16-b545-84b8a8f443a9"
          }
        ],
        "workspace": "/home/pedro/proyectos visual studio code/plugin_sdd",
        "created_at": "2026-12-16T16:49:08.063923+00:00",
        "generation": 6,
        "lease_until": "2026-12-16T16:51:08.132034+00:00",
        "catalog_digest": "e869a9162cb7c3e27e79e98647f2ad0a5380e3f450c88e8be60ac0d43d22a296",
        "preparation_id": "dcd170b9-21f9-483d-b1e3-265d30e1e71a",
        "configuration_digest": "940ab337126c6e092fee42ce2f6ca1db109b92893aa78b0b9680ba62480445f9"
      },
      {
        "owner": "f85e4720-3779-4f70-941c-2b2b37cbeba8",
        "reason": null,
        "status": "prepared",
        "task_id": "86cd481a-4d5e-4be7-9dfd-5fa298eaaaa2",
        "revisions": [
          {
            "digest": "4f16aec53ac19d5e6dde049832c6bca8773cfbc8d75921bb9de6d08afe1745fe",
            "test_id": "ba2674bc-5f1f-4124-9745-2aa689768adc",
            "test_revision_id": "183a2c3e-134b-4e45-ab1c-08a1ec6e289d"
          }
        ],
        "workspace": "/home/pedro/proyectos visual studio code/plugin_sdd",
        "created_at": "2026-12-16T16:48:34.932475+00:00",
        "generation": 7,
        "lease_until": "2026-12-16T16:50:35.001708+00:00",
        "catalog_digest": "b3cefe75a15a7c8455d6f8f39ff0e9bbfb011111094807b779b0cab59a2908bd",
        "preparation_id": "ef42bad1-665f-48b7-9ce3-8104da750b66",
        "configuration_digest": "940ab337126c6e092fee42ce2f6ca1db109b92893aa78b0b9680ba62480445f9"
      },
      {
        "owner": "32e63220-c12f-42ab-9a48-d0e330dfbe7a",
        "reason": null,
        "status": "prepared",
        "task_id": "de56ce7a-a71c-4aed-ac55-8675b67ef138",
        "revisions": [
          {
            "digest": "f9a099d7a2cd9f600e8454ad0576934e8feaf1f5108e3b70bb15340cd6cdaa82",
            "test_id": "ee4120c8-1f10-4526-ad2f-57a2098d3287",
            "test_revision_id": "122fb953-e1ec-40ce-863f-b749a0917092"
          }
        ],
        "workspace": "/home/pedro/proyectos visual studio code/plugin_sdd",
        "created_at": "2026-12-16T07:22:44.944450+00:00",
        "generation": 3,
        "lease_until": "2026-12-16T07:25:46.080329+00:00",
        "catalog_digest": "9472c0ccc42c1b90fa7d7f3ef212bb99d98b160894ba51d80d4e3657d4d6e8d8",
        "preparation_id": "f6747a84-c7e2-4b67-ae6e-edd116e6e230",
        "configuration_digest": "d3c275d4a98cfaf5d1342388e8d4cbb0d1b0ff1eafb3a9d7bab99183bdbb03c1"
      },
      {
        "owner": "544e3a6a-232c-4790-8f1d-7f31161fb5a3",
        "reason": null,
        "status": "prepared",
        "task_id": "43a93393-443b-4756-a5f2-4108550345fc",
        "revisions": [
          {
            "digest": "670eb61fd96c7b26d6b584fd3e9e8b31cb2bf1d628940be3a1797352a1603dc3",
            "test_id": "2f90c850-123a-46e5-aa55-63756fd2ee9e",
            "test_revision_id": "1e178b5c-5da3-4604-b23a-dbe436422a76"
          }
        ],
        "workspace": "/home/pedro/proyectos visual studio code/plugin_sdd",
        "created_at": "2026-12-16T16:41:54.830414+00:00",
        "generation": 8,
        "lease_until": "2026-12-16T16:45:25.973831+00:00",
        "catalog_digest": "51ef28e3504a8b681664a120d35b592ce52aa84a22ab961b7da8e51356ca857b",
        "preparation_id": "fc88ed01-f85b-477a-8afa-6ddc33b9a379",
        "configuration_digest": "fd5fc6c240fceef9da1346afd9255c04de8f642d1feba672f5c351e26a4efc26"
      }
    ],
    "DesignConstraint": [],
    "ExecutionReceipt": [
      {
        "fence": 8,
        "digest": "56631d3749243c5ec07fe90a0dfd4bb70c3cd529da5644bd9da1c71f3af1deaf",
        "run_id": "d7c80e19-3567-4262-954b-9179de7edf0d",
        "content": {
          "phase": "final",
          "runId": "0466e953-964c-4d95-a2ee-7ee315fc4f22",
          "schema": 1,
          "signal": null,
          "stderr": "----------------------------------------------------------------------\nRan 4 tests in 30.360s\n\nOK\n",
          "stdout": "__SDD_TEST_RESULT__{\"tests_run\": 4, \"failures\": 0, \"errors\": 0, \"skipped\": 0, \"expected_failures\": 0, \"unexpected_successes\": 0}\n",
          "taskId": "43a93393-443b-4756-a5f2-4108550345fc",
          "checkId": "test_1e178b5c5da34604b23adbe436422a76",
          "outcome": "passed",
          "exitCode": 0,
          "startedAt": "2026-12-16T16:45:14.498Z",
          "workspace": "/home/pedro/proyectos visual studio code/plugin_sdd",
          "finishedAt": "2026-12-16T16:45:47.172Z",
          "stderrSha256": "bebb39c4f60be5f7b74a0406ccf3255e5585699da82cd6980024710693d99f11",
          "stdoutSha256": "1a0a8c01e304ca012e9489f88b465262ad42720bb6d5b2217844908f09d1f661",
          "commandSha256": "4bdd8fe65bbed1bbae287e610ee867795c6c45858e39607a2401267409bdde0a",
          "snapshotPaths": [
            "gui_smoke_20261201",
            "plugin_sdd_v02-main/src/extension.ts",
            "plugin_sdd_v02-main/src/mcp/requirementsMcpClient.ts",
            "plugin_sdd_v02-main/src/mcp/sddFlowInventoryClient.ts",
            "plugin_sdd_v02-main/src/mcp/sddFlowInventoryContract.ts",
            "plugin_sdd_v02-main/src/ui/cascadeGeneration.ts",
            "plugin_sdd_v02-main/src/ui/markdownRenderer.ts",
            "plugin_sdd_v02-main/src/ui/requirementsCanvas.ts",
            "plugin_sdd_v02-main/src/ui/requirementsTelemetry.ts",
            "plugin_sdd_v02-main/src/ui/sddRequirementsView.ts",
            "tests/sdd/07f07ff5-dd07-48e4-8e31-1a18d1fae1bd/5",
            "tests/sdd/43a93393-443b-4756-a5f2-4108550345fc/8",
            "tests/sdd/86cd481a-4d5e-4be7-9dfd-5fa298eaaaa2/6",
            "tests/sdd/de56ce7a-a71c-4aed-ac55-8675b67ef138/6"
          ],
          "outputTruncated": false,
          "configurationDigest": "fd5fc6c240fceef9da1346afd9255c04de8f642d1feba672f5c351e26a4efc26",
          "workspaceSnapshotSha256": "74e23ea9eb0d18153d224dadd75fa80dadce0b41f9719d1eedcc3fe7217c45b7"
        },
        "task_id": "43a93393-443b-4756-a5f2-4108550345fc",
        "change_id": "73c59183-cd53-4aa0-831d-1a6a65710b64",
        "project_id": "6e2a61bf-2277-4a14-97cd-8099d2ccb7fe",
        "receipt_id": "0466e953-964c-4d95-a2ee-7ee315fc4f22"
      },
      {
        "fence": 8,
        "digest": "3ca2684c327290d625386459ff0c8581fad72ff01aeef61e31e8e0d2f11dbf01",
        "run_id": "d7c80e19-3567-4262-954b-9179de7edf0d",
        "content": {
          "phase": "final",
          "runId": "0a568d2f-a506-48f6-965e-54a1495e1068",
          "schema": 1,
          "signal": null,
          "stderr": "----------------------------------------------------------------------\nRan 5 tests in 13.382s\n\nOK\n",
          "stdout": "__SDD_TEST_RESULT__{\"tests_run\": 5, \"failures\": 0, \"errors\": 0, \"skipped\": 0, \"expected_failures\": 0, \"unexpected_successes\": 0}\n",
          "taskId": "07f07ff5-dd07-48e4-8e31-1a18d1fae1bd",
          "checkId": "test_c060a7b2c8024c16b54584b8a8f443a9",
          "outcome": "passed",
          "exitCode": 0,
          "startedAt": "2026-12-16T16:45:49.580Z",
          "workspace": "/home/pedro/proyectos visual studio code/plugin_sdd",
          "finishedAt": "2026-12-16T16:46:05.332Z",
          "stderrSha256": "197e707651a22e5ba0efde3765fde7b1625e988f7623cdde801fe7a2117f310f",
          "stdoutSha256": "7ad9dcb704e60354b86251692ff15fbac95fa6f2ac3f958ec0b961719e560c16",
          "commandSha256": "be4dab7050d862c3be03e4c2f2d14d7e6258ec9e724b2120a45c94f0edad3f39",
          "snapshotPaths": [
            "gui_smoke_20261201",
            "plugin_sdd_v02-main/src/extension.ts",
            "plugin_sdd_v02-main/src/mcp/requirementsMcpClient.ts",
            "plugin_sdd_v02-main/src/mcp/sddFlowInventoryClient.ts",
            "plugin_sdd_v02-main/src/mcp/sddFlowInventoryContract.ts",
            "plugin_sdd_v02-main/src/ui/cascadeGeneration.ts",
            "plugin_sdd_v02-main/src/ui/markdownRenderer.ts",
            "plugin_sdd_v02-main/src/ui/requirementsCanvas.ts",
            "plugin_sdd_v02-main/src/ui/requirementsTelemetry.ts",
            "plugin_sdd_v02-main/src/ui/sddRequirementsView.ts",
            "tests/sdd/07f07ff5-dd07-48e4-8e31-1a18d1fae1bd/5",
            "tests/sdd/43a93393-443b-4756-a5f2-4108550345fc/8",
            "tests/sdd/86cd481a-4d5e-4be7-9dfd-5fa298eaaaa2/6",
            "tests/sdd/de56ce7a-a71c-4aed-ac55-8675b67ef138/6"
          ],
          "outputTruncated": false,
          "configurationDigest": "fd5fc6c240fceef9da1346afd9255c04de8f642d1feba672f5c351e26a4efc26",
          "workspaceSnapshotSha256": "74e23ea9eb0d18153d224dadd75fa80dadce0b41f9719d1eedcc3fe7217c45b7"
        },
        "task_id": "07f07ff5-dd07-48e4-8e31-1a18d1fae1bd",
        "change_id": "73c59183-cd53-4aa0-831d-1a6a65710b64",
        "project_id": "6e2a61bf-2277-4a14-97cd-8099d2ccb7fe",
        "receipt_id": "0a568d2f-a506-48f6-965e-54a1495e1068"
      },
      {
        "fence": 3,
        "digest": "011f4f9a3ff682c49fa0b5fad8ba4180881910273e2442323d9cf7b0afa5309f",
        "run_id": "d7c80e19-3567-4262-954b-9179de7edf0d",
        "content": {
          "runId": "174b167d-e5a6-4929-a008-303d15c7f4a4",
          "schema": 1,
          "signal": null,
          "stderr": "----------------------------------------------------------------------\nRan 5 tests in 13.259s\n\nOK\n",
          "stdout": "__SDD_TEST_RESULT__{\"tests_run\": 5, \"failures\": 0, \"errors\": 0, \"skipped\": 0, \"expected_failures\": 0, \"unexpected_successes\": 0}\n",
          "taskId": "07f07ff5-dd07-48e4-8e31-1a18d1fae1bd",
          "checkId": "test_c060a7b2c8024c16b54584b8a8f443a9",
          "outcome": "passed",
          "exitCode": 0,
          "startedAt": "2026-12-16T07:49:10.381Z",
          "workspace": "/home/pedro/proyectos visual studio code/plugin_sdd",
          "finishedAt": "2026-12-16T07:49:25.894Z",
          "stderrSha256": "28ad181dd3552a97ad6d7df2fc2cf8002d9d00cdc2d878dd816aad7077c2e12b",
          "stdoutSha256": "7ad9dcb704e60354b86251692ff15fbac95fa6f2ac3f958ec0b961719e560c16",
          "commandSha256": "0f3b8c758fec001c74c73e0c85b9937e405ead881493f4fff93c28f55e3e91b4",
          "snapshotPaths": [
            "gui_smoke_20261201",
            "plugin_sdd_v02-main/src/extension.ts",
            "plugin_sdd_v02-main/src/mcp/requirementsMcpClient.ts",
            "plugin_sdd_v02-main/src/mcp/sddFlowInventoryClient.ts",
            "plugin_sdd_v02-main/src/mcp/sddFlowInventoryContract.ts",
            "plugin_sdd_v02-main/src/ui/cascadeGeneration.ts",
            "plugin_sdd_v02-main/src/ui/markdownRenderer.ts",
            "plugin_sdd_v02-main/src/ui/requirementsCanvas.ts",
            "plugin_sdd_v02-main/src/ui/requirementsTelemetry.ts",
            "plugin_sdd_v02-main/src/ui/sddRequirementsView.ts",
            "tests/sdd/07f07ff5-dd07-48e4-8e31-1a18d1fae1bd/4",
            "tests/sdd/43a93393-443b-4756-a5f2-4108550345fc/5",
            "tests/sdd/86cd481a-4d5e-4be7-9dfd-5fa298eaaaa2/5",
            "tests/sdd/de56ce7a-a71c-4aed-ac55-8675b67ef138/5"
          ],
          "outputTruncated": false,
          "configurationDigest": "88e758ad4b04f0e7fc3ab8064d7de7a806bee0ba66d34673989d1648a24706dd",
          "workspaceSnapshotSha256": "24b77b2f8fb5dc30286c274d41fe5d85dbdaf1d9689a026052fef26f1f1ce12d"
        },
        "task_id": "07f07ff5-dd07-48e4-8e31-1a18d1fae1bd",
        "change_id": "73c59183-cd53-4aa0-831d-1a6a65710b64",
        "project_id": "6e2a61bf-2277-4a14-97cd-8099d2ccb7fe",
        "receipt_id": "174b167d-e5a6-4929-a008-303d15c7f4a4"
      },
      {
        "fence": 9,
        "digest": "ef15427759144379774e1b9174cec3b08698c63c05088c4f9a2e809fc7677700",
        "run_id": "d7c80e19-3567-4262-954b-9179de7edf0d",
        "content": {
          "phase": "final",
          "runId": "4491873a-a64e-41a6-a689-6eb90437d6be",
          "schema": 1,
          "signal": null,
          "stderr": "----------------------------------------------------------------------\nRan 5 tests in 13.211s\n\nOK\n",
          "stdout": "__SDD_TEST_RESULT__{\"tests_run\": 5, \"failures\": 0, \"errors\": 0, \"skipped\": 0, \"expected_failures\": 0, \"unexpected_successes\": 0}\n",
          "taskId": "07f07ff5-dd07-48e4-8e31-1a18d1fae1bd",
          "checkId": "test_c060a7b2c8024c16b54584b8a8f443a9",
          "outcome": "passed",
          "exitCode": 0,
          "startedAt": "2026-12-16T16:55:19.421Z",
          "workspace": "/home/pedro/proyectos visual studio code/plugin_sdd",
          "finishedAt": "2026-12-16T16:55:34.885Z",
          "stderrSha256": "1052a17093ea30206326d934c119640bc9248e7853abfa3b02875100e19e9ca2",
          "stdoutSha256": "7ad9dcb704e60354b86251692ff15fbac95fa6f2ac3f958ec0b961719e560c16",
          "commandSha256": "b131e1eed5da09aa573e98aea4ee4e1b448934e781664fe55afd8bb28ec5ee6d",
          "snapshotPaths": [
            "gui_smoke_20261201",
            "plugin_sdd_v02-main/src/extension.ts",
            "plugin_sdd_v02-main/src/mcp/requirementsMcpClient.ts",
            "plugin_sdd_v02-main/src/mcp/sddFlowInventoryClient.ts",
            "plugin_sdd_v02-main/src/mcp/sddFlowInventoryContract.ts",
            "plugin_sdd_v02-main/src/ui/cascadeGeneration.ts",
            "plugin_sdd_v02-main/src/ui/markdownRenderer.ts",
            "plugin_sdd_v02-main/src/ui/requirementsCanvas.ts",
            "plugin_sdd_v02-main/src/ui/requirementsTelemetry.ts",
            "plugin_sdd_v02-main/src/ui/sddRequirementsView.ts",
            "tests/sdd/07f07ff5-dd07-48e4-8e31-1a18d1fae1bd/7",
            "tests/sdd/43a93393-443b-4756-a5f2-4108550345fc/9",
            "tests/sdd/86cd481a-4d5e-4be7-9dfd-5fa298eaaaa2/8",
            "tests/sdd/de56ce7a-a71c-4aed-ac55-8675b67ef138/8"
          ],
          "outputTruncated": false,
          "configurationDigest": "502aca3259c10866e3bd998e0ac4f046dddbde2e50d1f8eebdb21a53afc156a1",
          "workspaceSnapshotSha256": "7114136c69be7ee76a582fb3be11d4a91c7d7ac37e9d9741588f6d10f59cdbcf"
        },
        "task_id": "07f07ff5-dd07-48e4-8e31-1a18d1fae1bd",
        "change_id": "73c59183-cd53-4aa0-831d-1a6a65710b64",
        "project_id": "6e2a61bf-2277-4a14-97cd-8099d2ccb7fe",
        "receipt_id": "4491873a-a64e-41a6-a689-6eb90437d6be"
      },
      {
        "fence": 6,
        "digest": "62835fd1f860336edef10f269b7ac4fb480a37fc88ab4d874c35d284764ac55f",
        "run_id": "d7c80e19-3567-4262-954b-9179de7edf0d",
        "content": {
          "runId": "4d29ab0e-cb63-4ebc-8341-96ad91ed1559",
          "schema": 1,
          "signal": null,
          "stderr": "----------------------------------------------------------------------\nRan 4 tests in 30.297s\n\nOK\n",
          "stdout": "__SDD_TEST_RESULT__{\"tests_run\": 4, \"failures\": 0, \"errors\": 0, \"skipped\": 0, \"expected_failures\": 0, \"unexpected_successes\": 0}\n",
          "taskId": "43a93393-443b-4756-a5f2-4108550345fc",
          "checkId": "test_1e178b5c5da34604b23adbe436422a76",
          "outcome": "passed",
          "exitCode": 0,
          "startedAt": "2026-12-16T16:43:30.406Z",
          "workspace": "/home/pedro/proyectos visual studio code/plugin_sdd",
          "finishedAt": "2026-12-16T16:44:02.999Z",
          "stderrSha256": "26e3fec8cf47979db2b55b058df7e9dfb1a0abda2792f20300022d7e0eb64070",
          "stdoutSha256": "1a0a8c01e304ca012e9489f88b465262ad42720bb6d5b2217844908f09d1f661",
          "commandSha256": "4bdd8fe65bbed1bbae287e610ee867795c6c45858e39607a2401267409bdde0a",
          "snapshotPaths": [
            "gui_smoke_20261201",
            "plugin_sdd_v02-main/src/extension.ts",
            "plugin_sdd_v02-main/src/mcp/requirementsMcpClient.ts",
            "plugin_sdd_v02-main/src/mcp/sddFlowInventoryClient.ts",
            "plugin_sdd_v02-main/src/mcp/sddFlowInventoryContract.ts",
            "plugin_sdd_v02-main/src/ui/cascadeGeneration.ts",
            "plugin_sdd_v02-main/src/ui/markdownRenderer.ts",
            "plugin_sdd_v02-main/src/ui/requirementsCanvas.ts",
            "plugin_sdd_v02-main/src/ui/requirementsTelemetry.ts",
            "plugin_sdd_v02-main/src/ui/sddRequirementsView.ts",
            "tests/sdd/07f07ff5-dd07-48e4-8e31-1a18d1fae1bd/5",
            "tests/sdd/43a93393-443b-4756-a5f2-4108550345fc/8",
            "tests/sdd/86cd481a-4d5e-4be7-9dfd-5fa298eaaaa2/6",
            "tests/sdd/de56ce7a-a71c-4aed-ac55-8675b67ef138/6"
          ],
          "outputTruncated": false,
          "configurationDigest": "fd5fc6c240fceef9da1346afd9255c04de8f642d1feba672f5c351e26a4efc26",
          "workspaceSnapshotSha256": "74e23ea9eb0d18153d224dadd75fa80dadce0b41f9719d1eedcc3fe7217c45b7"
        },
        "task_id": "43a93393-443b-4756-a5f2-4108550345fc",
        "change_id": "73c59183-cd53-4aa0-831d-1a6a65710b64",
        "project_id": "6e2a61bf-2277-4a14-97cd-8099d2ccb7fe",
        "receipt_id": "4d29ab0e-cb63-4ebc-8341-96ad91ed1559"
      },
      {
        "fence": 2,
        "digest": "3beb7339eeb448b822029807174d54f38a9f98ee1ccf68ae87489267cbe74ca6",
        "run_id": "d7c80e19-3567-4262-954b-9179de7edf0d",
        "content": {
          "runId": "5d994f9b-93a9-42cd-befa-773ca7de21d5",
          "schema": 1,
          "signal": null,
          "stderr": "----------------------------------------------------------------------\nRan 6 tests in 21.113s\n\nOK\n",
          "stdout": "__SDD_TEST_RESULT__{\"tests_run\": 6, \"failures\": 0, \"errors\": 0, \"skipped\": 0, \"expected_failures\": 0, \"unexpected_successes\": 0}\n",
          "taskId": "de56ce7a-a71c-4aed-ac55-8675b67ef138",
          "checkId": "test_122fb953e1ec40ce863fb749a0917092",
          "outcome": "passed",
          "exitCode": 0,
          "startedAt": "2026-12-16T07:46:30.205Z",
          "workspace": "/home/pedro/proyectos visual studio code/plugin_sdd",
          "finishedAt": "2026-12-16T07:46:51.418Z",
          "stderrSha256": "3e328380efd0b56acfebf46f57a5db6cac2d5fd4560b4541aa69fef4bd0ea795",
          "stdoutSha256": "61d41be522277262891a2c25f61734dba6e5d7166aaf33f68d9ff6df1e8374b5",
          "commandSha256": "ea6e77ec5b8c5096018fd957326aba247b93b4d6d00dd27de6b8e24af341e0ad",
          "snapshotPaths": [
            "gui_smoke_20261201",
            "plugin_sdd_v02-main/src/extension.ts",
            "plugin_sdd_v02-main/src/mcp/requirementsMcpClient.ts",
            "plugin_sdd_v02-main/src/mcp/sddFlowInventoryClient.ts",
            "plugin_sdd_v02-main/src/mcp/sddFlowInventoryContract.ts",
            "plugin_sdd_v02-main/src/ui/cascadeGeneration.ts",
            "plugin_sdd_v02-main/src/ui/markdownRenderer.ts",
            "plugin_sdd_v02-main/src/ui/requirementsCanvas.ts",
            "plugin_sdd_v02-main/src/ui/requirementsTelemetry.ts",
            "plugin_sdd_v02-main/src/ui/sddRequirementsView.ts",
            "tests/sdd/07f07ff5-dd07-48e4-8e31-1a18d1fae1bd/4",
            "tests/sdd/43a93393-443b-4756-a5f2-4108550345fc/5",
            "tests/sdd/86cd481a-4d5e-4be7-9dfd-5fa298eaaaa2/5",
            "tests/sdd/de56ce7a-a71c-4aed-ac55-8675b67ef138/5"
          ],
          "outputTruncated": false,
          "configurationDigest": "88e758ad4b04f0e7fc3ab8064d7de7a806bee0ba66d34673989d1648a24706dd",
          "workspaceSnapshotSha256": "0f7b769fc7dda516e14a0a86d2c0005145780a05fb8b8f45c9ee0ec30f1d4fed"
        },
        "task_id": "de56ce7a-a71c-4aed-ac55-8675b67ef138",
        "change_id": "73c59183-cd53-4aa0-831d-1a6a65710b64",
        "project_id": "6e2a61bf-2277-4a14-97cd-8099d2ccb7fe",
        "receipt_id": "5d994f9b-93a9-42cd-befa-773ca7de21d5"
      },
      {
        "fence": 1,
        "digest": "1b3116a326e7a7ed43dfa1683eba7ce92f3a1b5d6a0a8e3043defc9c48821dd2",
        "run_id": "d7c80e19-3567-4262-954b-9179de7edf0d",
        "content": {
          "runId": "6112e9e0-fb6a-4662-bd53-3e57b0c31b53",
          "schema": 1,
          "signal": null,
          "stderr": "----------------------------------------------------------------------\nRan 3 tests in 2.919s\n\nOK\n",
          "stdout": "__SDD_TEST_RESULT__{\"tests_run\": 3, \"failures\": 0, \"errors\": 0, \"skipped\": 0, \"expected_failures\": 0, \"unexpected_successes\": 0}\n",
          "taskId": "86cd481a-4d5e-4be7-9dfd-5fa298eaaaa2",
          "checkId": "test_183a2c3e134b4e45ab1c08a1ec6e289d",
          "outcome": "passed",
          "exitCode": 0,
          "startedAt": "2026-12-16T07:45:16.166Z",
          "workspace": "/home/pedro/proyectos visual studio code/plugin_sdd",
          "finishedAt": "2026-12-16T07:45:19.180Z",
          "stderrSha256": "da11f56e4b69e5a78dbafdc4c283613ff57e586e894348a1342de7857610912c",
          "stdoutSha256": "20eb29689f91f7766e7dbeae06664b1b86dcdb0d1320612165cdc12855c44e82",
          "commandSha256": "394ff58668508eeb4a4e85738f33d33577fae6da106b8ef1f4c419cce928c1ff",
          "snapshotPaths": [
            "gui_smoke_20261201",
            "plugin_sdd_v02-main/src/extension.ts",
            "plugin_sdd_v02-main/src/mcp/requirementsMcpClient.ts",
            "plugin_sdd_v02-main/src/mcp/sddFlowInventoryClient.ts",
            "plugin_sdd_v02-main/src/mcp/sddFlowInventoryContract.ts",
            "plugin_sdd_v02-main/src/ui/cascadeGeneration.ts",
            "plugin_sdd_v02-main/src/ui/markdownRenderer.ts",
            "plugin_sdd_v02-main/src/ui/requirementsCanvas.ts",
            "plugin_sdd_v02-main/src/ui/requirementsTelemetry.ts",
            "plugin_sdd_v02-main/src/ui/sddRequirementsView.ts",
            "tests/sdd/07f07ff5-dd07-48e4-8e31-1a18d1fae1bd/4",
            "tests/sdd/43a93393-443b-4756-a5f2-4108550345fc/5",
            "tests/sdd/86cd481a-4d5e-4be7-9dfd-5fa298eaaaa2/5",
            "tests/sdd/de56ce7a-a71c-4aed-ac55-8675b67ef138/5"
          ],
          "outputTruncated": false,
          "configurationDigest": "88e758ad4b04f0e7fc3ab8064d7de7a806bee0ba66d34673989d1648a24706dd",
          "workspaceSnapshotSha256": "18d3e85194b52cd9bf8128f57f43c44bf0b871d903d6d70c8737371897851f4f"
        },
        "task_id": "86cd481a-4d5e-4be7-9dfd-5fa298eaaaa2",
        "change_id": "73c59183-cd53-4aa0-831d-1a6a65710b64",
        "project_id": "6e2a61bf-2277-4a14-97cd-8099d2ccb7fe",
        "receipt_id": "6112e9e0-fb6a-4662-bd53-3e57b0c31b53"
      },
      {
        "fence": 8,
        "digest": "451ade1a087e20d2c363fb94d86e0dba4c8c990af9ef514863d5739db9385816",
        "run_id": "d7c80e19-3567-4262-954b-9179de7edf0d",
        "content": {
          "phase": "final",
          "runId": "85c8f03d-3a22-4a41-bf17-2437f95251c5",
          "schema": 1,
          "signal": null,
          "stderr": "----------------------------------------------------------------------\nRan 6 tests in 21.671s\n\nOK\n",
          "stdout": "__SDD_TEST_RESULT__{\"tests_run\": 6, \"failures\": 0, \"errors\": 0, \"skipped\": 0, \"expected_failures\": 0, \"unexpected_successes\": 0}\n",
          "taskId": "de56ce7a-a71c-4aed-ac55-8675b67ef138",
          "checkId": "test_122fb953e1ec40ce863fb749a0917092",
          "outcome": "passed",
          "exitCode": 0,
          "startedAt": "2026-12-16T16:44:52.709Z",
          "workspace": "/home/pedro/proyectos visual studio code/plugin_sdd",
          "finishedAt": "2026-12-16T16:45:14.487Z",
          "stderrSha256": "cc986397f88a521fe48b20913dda7f21c80fef65d7cb3dd0c23fdd747edcfcfc",
          "stdoutSha256": "61d41be522277262891a2c25f61734dba6e5d7166aaf33f68d9ff6df1e8374b5",
          "commandSha256": "26bdc36c9c90f60b210eb22f2f4f044f15dc2bbfe43ab87736a7eb36d7f47caa",
          "snapshotPaths": [
            "gui_smoke_20261201",
            "plugin_sdd_v02-main/src/extension.ts",
            "plugin_sdd_v02-main/src/mcp/requirementsMcpClient.ts",
            "plugin_sdd_v02-main/src/mcp/sddFlowInventoryClient.ts",
            "plugin_sdd_v02-main/src/mcp/sddFlowInventoryContract.ts",
            "plugin_sdd_v02-main/src/ui/cascadeGeneration.ts",
            "plugin_sdd_v02-main/src/ui/markdownRenderer.ts",
            "plugin_sdd_v02-main/src/ui/requirementsCanvas.ts",
            "plugin_sdd_v02-main/src/ui/requirementsTelemetry.ts",
            "plugin_sdd_v02-main/src/ui/sddRequirementsView.ts",
            "tests/sdd/07f07ff5-dd07-48e4-8e31-1a18d1fae1bd/5",
            "tests/sdd/43a93393-443b-4756-a5f2-4108550345fc/8",
            "tests/sdd/86cd481a-4d5e-4be7-9dfd-5fa298eaaaa2/6",
            "tests/sdd/de56ce7a-a71c-4aed-ac55-8675b67ef138/6"
          ],
          "outputTruncated": false,
          "configurationDigest": "fd5fc6c240fceef9da1346afd9255c04de8f642d1feba672f5c351e26a4efc26",
          "workspaceSnapshotSha256": "74e23ea9eb0d18153d224dadd75fa80dadce0b41f9719d1eedcc3fe7217c45b7"
        },
        "task_id": "de56ce7a-a71c-4aed-ac55-8675b67ef138",
        "change_id": "73c59183-cd53-4aa0-831d-1a6a65710b64",
        "project_id": "6e2a61bf-2277-4a14-97cd-8099d2ccb7fe",
        "receipt_id": "85c8f03d-3a22-4a41-bf17-2437f95251c5"
      },
      {
        "fence": 9,
        "digest": "acf6c8aecaec4d74c91c076f01258c157bfa3c493531af9d45539480cdfaceb0",
        "run_id": "d7c80e19-3567-4262-954b-9179de7edf0d",
        "content": {
          "phase": "final",
          "runId": "8bdbe2b2-b39a-402b-8bfe-89f00b69eeeb",
          "schema": 1,
          "signal": null,
          "stderr": "----------------------------------------------------------------------\nRan 6 tests in 21.357s\n\nOK\n",
          "stdout": "__SDD_TEST_RESULT__{\"tests_run\": 6, \"failures\": 0, \"errors\": 0, \"skipped\": 0, \"expected_failures\": 0, \"unexpected_successes\": 0}\n",
          "taskId": "de56ce7a-a71c-4aed-ac55-8675b67ef138",
          "checkId": "test_122fb953e1ec40ce863fb749a0917092",
          "outcome": "passed",
          "exitCode": 0,
          "startedAt": "2026-12-16T16:54:57.953Z",
          "workspace": "/home/pedro/proyectos visual studio code/plugin_sdd",
          "finishedAt": "2026-12-16T16:55:19.409Z",
          "stderrSha256": "cdc1efeb95bd37598cdcb13a29480bf9a1d8b016fcb77d7b1c91720f2d994e59",
          "stdoutSha256": "61d41be522277262891a2c25f61734dba6e5d7166aaf33f68d9ff6df1e8374b5",
          "commandSha256": "4e0f9f11f318673762546048eeb6d5767a0881a1c4398962073e1332cf88e2ad",
          "snapshotPaths": [
            "gui_smoke_20261201",
            "plugin_sdd_v02-main/src/extension.ts",
            "plugin_sdd_v02-main/src/mcp/requirementsMcpClient.ts",
            "plugin_sdd_v02-main/src/mcp/sddFlowInventoryClient.ts",
            "plugin_sdd_v02-main/src/mcp/sddFlowInventoryContract.ts",
            "plugin_sdd_v02-main/src/ui/cascadeGeneration.ts",
            "plugin_sdd_v02-main/src/ui/markdownRenderer.ts",
            "plugin_sdd_v02-main/src/ui/requirementsCanvas.ts",
            "plugin_sdd_v02-main/src/ui/requirementsTelemetry.ts",
            "plugin_sdd_v02-main/src/ui/sddRequirementsView.ts",
            "tests/sdd/07f07ff5-dd07-48e4-8e31-1a18d1fae1bd/7",
            "tests/sdd/43a93393-443b-4756-a5f2-4108550345fc/9",
            "tests/sdd/86cd481a-4d5e-4be7-9dfd-5fa298eaaaa2/8",
            "tests/sdd/de56ce7a-a71c-4aed-ac55-8675b67ef138/8"
          ],
          "outputTruncated": false,
          "configurationDigest": "502aca3259c10866e3bd998e0ac4f046dddbde2e50d1f8eebdb21a53afc156a1",
          "workspaceSnapshotSha256": "7114136c69be7ee76a582fb3be11d4a91c7d7ac37e9d9741588f6d10f59cdbcf"
        },
        "task_id": "de56ce7a-a71c-4aed-ac55-8675b67ef138",
        "change_id": "73c59183-cd53-4aa0-831d-1a6a65710b64",
        "project_id": "6e2a61bf-2277-4a14-97cd-8099d2ccb7fe",
        "receipt_id": "8bdbe2b2-b39a-402b-8bfe-89f00b69eeeb"
      },
      {
        "fence": 7,
        "digest": "400d87468fdd4d3bc27b32367241d6154468ab16a5b632ead638682ad041ad63",
        "run_id": "d7c80e19-3567-4262-954b-9179de7edf0d",
        "content": {
          "runId": "a9ccf987-f9ac-4a7e-9f6a-025d527a0d80",
          "schema": 1,
          "signal": null,
          "stderr": "----------------------------------------------------------------------\nRan 4 tests in 31.258s\n\nOK\n",
          "stdout": "__SDD_TEST_RESULT__{\"tests_run\": 4, \"failures\": 0, \"errors\": 0, \"skipped\": 0, \"expected_failures\": 0, \"unexpected_successes\": 0}\n",
          "taskId": "43a93393-443b-4756-a5f2-4108550345fc",
          "checkId": "test_1e178b5c5da34604b23adbe436422a76",
          "outcome": "passed",
          "exitCode": 0,
          "startedAt": "2026-12-16T16:44:10.238Z",
          "workspace": "/home/pedro/proyectos visual studio code/plugin_sdd",
          "finishedAt": "2026-12-16T16:44:44.259Z",
          "stderrSha256": "bfd34228d76fb9f54e34dc95db6d94ae67a060bef1ca9722701601d5d22b3d4c",
          "stdoutSha256": "1a0a8c01e304ca012e9489f88b465262ad42720bb6d5b2217844908f09d1f661",
          "commandSha256": "4bdd8fe65bbed1bbae287e610ee867795c6c45858e39607a2401267409bdde0a",
          "snapshotPaths": [
            "gui_smoke_20261201",
            "plugin_sdd_v02-main/src/extension.ts",
            "plugin_sdd_v02-main/src/mcp/requirementsMcpClient.ts",
            "plugin_sdd_v02-main/src/mcp/sddFlowInventoryClient.ts",
            "plugin_sdd_v02-main/src/mcp/sddFlowInventoryContract.ts",
            "plugin_sdd_v02-main/src/ui/cascadeGeneration.ts",
            "plugin_sdd_v02-main/src/ui/markdownRenderer.ts",
            "plugin_sdd_v02-main/src/ui/requirementsCanvas.ts",
            "plugin_sdd_v02-main/src/ui/requirementsTelemetry.ts",
            "plugin_sdd_v02-main/src/ui/sddRequirementsView.ts",
            "tests/sdd/07f07ff5-dd07-48e4-8e31-1a18d1fae1bd/5",
            "tests/sdd/43a93393-443b-4756-a5f2-4108550345fc/8",
            "tests/sdd/86cd481a-4d5e-4be7-9dfd-5fa298eaaaa2/6",
            "tests/sdd/de56ce7a-a71c-4aed-ac55-8675b67ef138/6"
          ],
          "outputTruncated": false,
          "configurationDigest": "fd5fc6c240fceef9da1346afd9255c04de8f642d1feba672f5c351e26a4efc26",
          "workspaceSnapshotSha256": "74e23ea9eb0d18153d224dadd75fa80dadce0b41f9719d1eedcc3fe7217c45b7"
        },
        "task_id": "43a93393-443b-4756-a5f2-4108550345fc",
        "change_id": "73c59183-cd53-4aa0-831d-1a6a65710b64",
        "project_id": "6e2a61bf-2277-4a14-97cd-8099d2ccb7fe",
        "receipt_id": "a9ccf987-f9ac-4a7e-9f6a-025d527a0d80"
      },
      {
        "fence": 5,
        "digest": "51f9eeec716a4f78561876c923d4b977763227056cbda66743010e0c4174d4af",
        "run_id": "d7c80e19-3567-4262-954b-9179de7edf0d",
        "content": {
          "runId": "bc1adaaf-ff81-4b3c-a25f-aee7cd10f237",
          "schema": 1,
          "signal": null,
          "stderr": "test_invalid_identity_incompatible_and_transport_failures_are_retryable (sdd_test.CanvasInventoryIntegrationTests.test_invalid_identity_incompatible_and_transpo\nTraceback (most recent call last):\n  File \"/workspace/tests/sdd/43a93393-443b-4756-a5f2-4108550345fc/7/test_1e178b5c5da34604b23adbe436422a76.py\", line 243, in test_invalid_identity_incompatible_and_transport_failures_are_retryable\n    self.assertIn(expected_message, failure.get(\"message\", \"\"))\nAssertionError: 'actualiza MCP-SDD' not found in 'Se requiere actualizar MCP-SDD: inventario no disponible (tool-unavailable: MCP-SDD no anuncia get_sdd_flow_inventory.). Actualiza MCP-SDD y reintenta.'\n\ntest_invalid_identity_incompatible_and_transport_failures_are_retryable (sdd_test.CanvasInventoryIntegrationTests.test_invalid_identity_incompatible_and_transpo\nTraceback (most recent call last):\n  File \"/workspace/tests/sdd/43a93393-443b-4756-a5f2-4108550345fc/7/test_1e178b5c5da34604b23adbe436422a76.py\", line 243, in test_invalid_identity_incompatible_and_transport_failures_are_retryable\n    self.assertIn(expected_message, failure.get(\"message\", \"\"))\nAssertionError: 'actualiza MCP-SDD' not found in 'Se requiere actualizar MCP-SDD: inventario no disponible (ECONNREFUSED: servicio MCP-SDD indisponible.). Actualiza MCP-SDD y reintenta.'\n\ntest_invalid_identity_incompatible_and_transport_failures_are_retryable (sdd_test.CanvasInventoryIntegrationTests.test_invalid_identity_incompatible_and_transpo\nTraceback (most recent call last):\n  File \"/workspace/tests/sdd/43a93393-443b-4756-a5f2-4108550345fc/7/test_1e178b5c5da34604b23adbe436422a76.py\", line 243, in test_invalid_identity_incompatible_and_transport_failures_are_retryable\n    self.assertIn(expected_message, failure.get(\"message\", \"\"))\nAssertionError: 'actualiza MCP-SDD' not found in 'Se requiere actualizar MCP-SDD: versión de inventario incompatible. Actualiza MCP-SDD y reintenta.'\n\n----------------------------------------------------------------------\nRan 4 tests in 28.374s\n\nFAILED (failures=3)\n",
          "stdout": "__SDD_TEST_RESULT__{\"tests_run\": 4, \"failures\": 3, \"errors\": 0, \"skipped\": 0, \"expected_failures\": 0, \"unexpected_successes\": 0}\n",
          "taskId": "43a93393-443b-4756-a5f2-4108550345fc",
          "checkId": "test_1e178b5c5da34604b23adbe436422a76",
          "outcome": "failed",
          "exitCode": 1,
          "startedAt": "2026-12-16T16:40:01.027Z",
          "workspace": "/home/pedro/proyectos visual studio code/plugin_sdd",
          "finishedAt": "2026-12-16T16:40:31.867Z",
          "stderrSha256": "72585f5b7a41329c953ef6ae4a87a9da42572c06d97e3325712fdf65b1d71350",
          "stdoutSha256": "c046a7ed0559510ca5835edac2e6f9e05687c4eb7a26a7cbd66178cad63185cd",
          "commandSha256": "08a550b7e4785013b4e3d51dfc97372414f524801b2c18a0ac1cde110f2f572c",
          "snapshotPaths": [
            "gui_smoke_20261201",
            "plugin_sdd_v02-main/src/extension.ts",
            "plugin_sdd_v02-main/src/mcp/requirementsMcpClient.ts",
            "plugin_sdd_v02-main/src/mcp/sddFlowInventoryClient.ts",
            "plugin_sdd_v02-main/src/mcp/sddFlowInventoryContract.ts",
            "plugin_sdd_v02-main/src/ui/cascadeGeneration.ts",
            "plugin_sdd_v02-main/src/ui/markdownRenderer.ts",
            "plugin_sdd_v02-main/src/ui/requirementsCanvas.ts",
            "plugin_sdd_v02-main/src/ui/requirementsTelemetry.ts",
            "plugin_sdd_v02-main/src/ui/sddRequirementsView.ts",
            "tests/sdd/07f07ff5-dd07-48e4-8e31-1a18d1fae1bd/5",
            "tests/sdd/43a93393-443b-4756-a5f2-4108550345fc/7",
            "tests/sdd/86cd481a-4d5e-4be7-9dfd-5fa298eaaaa2/6",
            "tests/sdd/de56ce7a-a71c-4aed-ac55-8675b67ef138/6"
          ],
          "outputTruncated": false,
          "configurationDigest": "fd5fc6c240fceef9da1346afd9255c04de8f642d1feba672f5c351e26a4efc26",
          "workspaceSnapshotSha256": "7b27aa331a2c9122749455a277dbfa034d95ef8505dc94c6dc5aa5c6b3dd4f9c"
        },
        "task_id": "43a93393-443b-4756-a5f2-4108550345fc",
        "change_id": "73c59183-cd53-4aa0-831d-1a6a65710b64",
        "project_id": "6e2a61bf-2277-4a14-97cd-8099d2ccb7fe",
        "receipt_id": "bc1adaaf-ff81-4b3c-a25f-aee7cd10f237"
      },
      {
        "fence": 8,
        "digest": "35b8ecf8506e12200912e92fdc472de940fca8167e36909d97c51ab73b065c99",
        "run_id": "d7c80e19-3567-4262-954b-9179de7edf0d",
        "content": {
          "phase": "final",
          "runId": "ceb671be-f274-42dc-9c92-4e23bab00a56",
          "schema": 1,
          "signal": null,
          "stderr": "----------------------------------------------------------------------\nRan 3 tests in 2.959s\n\nOK\n",
          "stdout": "__SDD_TEST_RESULT__{\"tests_run\": 3, \"failures\": 0, \"errors\": 0, \"skipped\": 0, \"expected_failures\": 0, \"unexpected_successes\": 0}\n",
          "taskId": "86cd481a-4d5e-4be7-9dfd-5fa298eaaaa2",
          "checkId": "test_183a2c3e134b4e45ab1c08a1ec6e289d",
          "outcome": "passed",
          "exitCode": 0,
          "startedAt": "2026-12-16T16:44:49.606Z",
          "workspace": "/home/pedro/proyectos visual studio code/plugin_sdd",
          "finishedAt": "2026-12-16T16:44:52.698Z",
          "stderrSha256": "d897449695f1d6f896e25669ecbf14e7c51a499e3c5dfb622808e89d1af4b784",
          "stdoutSha256": "20eb29689f91f7766e7dbeae06664b1b86dcdb0d1320612165cdc12855c44e82",
          "commandSha256": "b3cc70ac4612264d55ebb25a06e840e282845315101631f116a12e9dea8ba061",
          "snapshotPaths": [
            "gui_smoke_20261201",
            "plugin_sdd_v02-main/src/extension.ts",
            "plugin_sdd_v02-main/src/mcp/requirementsMcpClient.ts",
            "plugin_sdd_v02-main/src/mcp/sddFlowInventoryClient.ts",
            "plugin_sdd_v02-main/src/mcp/sddFlowInventoryContract.ts",
            "plugin_sdd_v02-main/src/ui/cascadeGeneration.ts",
            "plugin_sdd_v02-main/src/ui/markdownRenderer.ts",
            "plugin_sdd_v02-main/src/ui/requirementsCanvas.ts",
            "plugin_sdd_v02-main/src/ui/requirementsTelemetry.ts",
            "plugin_sdd_v02-main/src/ui/sddRequirementsView.ts",
            "tests/sdd/07f07ff5-dd07-48e4-8e31-1a18d1fae1bd/5",
            "tests/sdd/43a93393-443b-4756-a5f2-4108550345fc/8",
            "tests/sdd/86cd481a-4d5e-4be7-9dfd-5fa298eaaaa2/6",
            "tests/sdd/de56ce7a-a71c-4aed-ac55-8675b67ef138/6"
          ],
          "outputTruncated": false,
          "configurationDigest": "fd5fc6c240fceef9da1346afd9255c04de8f642d1feba672f5c351e26a4efc26",
          "workspaceSnapshotSha256": "74e23ea9eb0d18153d224dadd75fa80dadce0b41f9719d1eedcc3fe7217c45b7"
        },
        "task_id": "86cd481a-4d5e-4be7-9dfd-5fa298eaaaa2",
        "change_id": "73c59183-cd53-4aa0-831d-1a6a65710b64",
        "project_id": "6e2a61bf-2277-4a14-97cd-8099d2ccb7fe",
        "receipt_id": "ceb671be-f274-42dc-9c92-4e23bab00a56"
      },
      {
        "fence": 9,
        "digest": "4af8cd5112ffaca286a90b45fc6a9e7a6c59213c2cde1f94f0d95df31a0ad13c",
        "run_id": "d7c80e19-3567-4262-954b-9179de7edf0d",
        "content": {
          "phase": "final",
          "runId": "ecfdc07c-8217-47c7-9f7c-beee83b3bd1f",
          "schema": 1,
          "signal": null,
          "stderr": "----------------------------------------------------------------------\nRan 3 tests in 2.873s\n\nOK\n",
          "stdout": "__SDD_TEST_RESULT__{\"tests_run\": 3, \"failures\": 0, \"errors\": 0, \"skipped\": 0, \"expected_failures\": 0, \"unexpected_successes\": 0}\n",
          "taskId": "86cd481a-4d5e-4be7-9dfd-5fa298eaaaa2",
          "checkId": "test_183a2c3e134b4e45ab1c08a1ec6e289d",
          "outcome": "passed",
          "exitCode": 0,
          "startedAt": "2026-12-16T16:54:54.968Z",
          "workspace": "/home/pedro/proyectos visual studio code/plugin_sdd",
          "finishedAt": "2026-12-16T16:54:57.941Z",
          "stderrSha256": "826d6b598859b223a5d4b93c895bd91f2bb976a30f6e7064342c950e7f0433f3",
          "stdoutSha256": "20eb29689f91f7766e7dbeae06664b1b86dcdb0d1320612165cdc12855c44e82",
          "commandSha256": "7063c8c84311053ddd5a303ea8029b25249d98942ad5f433935bf2a803e1a167",
          "snapshotPaths": [
            "gui_smoke_20261201",
            "plugin_sdd_v02-main/src/extension.ts",
            "plugin_sdd_v02-main/src/mcp/requirementsMcpClient.ts",
            "plugin_sdd_v02-main/src/mcp/sddFlowInventoryClient.ts",
            "plugin_sdd_v02-main/src/mcp/sddFlowInventoryContract.ts",
            "plugin_sdd_v02-main/src/ui/cascadeGeneration.ts",
            "plugin_sdd_v02-main/src/ui/markdownRenderer.ts",
            "plugin_sdd_v02-main/src/ui/requirementsCanvas.ts",
            "plugin_sdd_v02-main/src/ui/requirementsTelemetry.ts",
            "plugin_sdd_v02-main/src/ui/sddRequirementsView.ts",
            "tests/sdd/07f07ff5-dd07-48e4-8e31-1a18d1fae1bd/7",
            "tests/sdd/43a93393-443b-4756-a5f2-4108550345fc/9",
            "tests/sdd/86cd481a-4d5e-4be7-9dfd-5fa298eaaaa2/8",
            "tests/sdd/de56ce7a-a71c-4aed-ac55-8675b67ef138/8"
          ],
          "outputTruncated": false,
          "configurationDigest": "502aca3259c10866e3bd998e0ac4f046dddbde2e50d1f8eebdb21a53afc156a1",
          "workspaceSnapshotSha256": "7114136c69be7ee76a582fb3be11d4a91c7d7ac37e9d9741588f6d10f59cdbcf"
        },
        "task_id": "86cd481a-4d5e-4be7-9dfd-5fa298eaaaa2",
        "change_id": "73c59183-cd53-4aa0-831d-1a6a65710b64",
        "project_id": "6e2a61bf-2277-4a14-97cd-8099d2ccb7fe",
        "receipt_id": "ecfdc07c-8217-47c7-9f7c-beee83b3bd1f"
      },
      {
        "fence": 4,
        "digest": "99b819f04b487a0e00b6ccb557b88b7d4b16aa0a2e557407bbb4c1df31566775",
        "run_id": "d7c80e19-3567-4262-954b-9179de7edf0d",
        "content": {
          "runId": "f1200534-b30f-4815-8c12-00f0fcca3d0c",
          "schema": 1,
          "signal": null,
          "stderr": "test_inventory_selection_retry_and_read_only_integration (sdd_test.CanvasInventoryIntegrationTests.test_inventory_selection_retry_and_read_only_integration)\nTraceback (most recent call last):\n  File \"/workspace/tests/sdd/43a93393-443b-4756-a5f2-4108550345fc/5/test_1e178b5c5da34604b23adbe436422a76.py\", line 70, in test_inventory_selection_retry_and_read_only_integration\n    self.assertGreaterEqual(len(all_flow_calls), 2, \"Cada selección debe consultar el inventario\")\nAssertionError: 0 not greater than or equal to 2 : Cada selección debe consultar el inventario\n\n----------------------------------------------------------------------\nRan 1 test in 0.933s\n\nFAILED (failures=1)\n",
          "stdout": "__SDD_TEST_RESULT__{\"tests_run\": 1, \"failures\": 1, \"errors\": 0, \"skipped\": 0, \"expected_failures\": 0, \"unexpected_successes\": 0}\n",
          "taskId": "43a93393-443b-4756-a5f2-4108550345fc",
          "checkId": "test_1e178b5c5da34604b23adbe436422a76",
          "outcome": "failed",
          "exitCode": 1,
          "startedAt": "2026-12-16T07:53:24.829Z",
          "workspace": "/home/pedro/proyectos visual studio code/plugin_sdd",
          "finishedAt": "2026-12-16T07:53:28.048Z",
          "stderrSha256": "1749e88c18fea8660a6f5290a3acf126b2cae24db25356be01815da7f518ebb6",
          "stdoutSha256": "4a0b57c57884a22b87d8fa8229a7d28be9c43264e9f7f170bba304ec1934dd4d",
          "commandSha256": "f57ea16da6c47618ec4b455dee5533afc37218119b77c908094389c3ac06bd32",
          "snapshotPaths": [
            "gui_smoke_20261201",
            "plugin_sdd_v02-main/src/extension.ts",
            "plugin_sdd_v02-main/src/mcp/requirementsMcpClient.ts",
            "plugin_sdd_v02-main/src/mcp/sddFlowInventoryClient.ts",
            "plugin_sdd_v02-main/src/mcp/sddFlowInventoryContract.ts",
            "plugin_sdd_v02-main/src/ui/cascadeGeneration.ts",
            "plugin_sdd_v02-main/src/ui/markdownRenderer.ts",
            "plugin_sdd_v02-main/src/ui/requirementsCanvas.ts",
            "plugin_sdd_v02-main/src/ui/requirementsTelemetry.ts",
            "plugin_sdd_v02-main/src/ui/sddRequirementsView.ts",
            "tests/sdd/07f07ff5-dd07-48e4-8e31-1a18d1fae1bd/4",
            "tests/sdd/43a93393-443b-4756-a5f2-4108550345fc/5",
            "tests/sdd/86cd481a-4d5e-4be7-9dfd-5fa298eaaaa2/5",
            "tests/sdd/de56ce7a-a71c-4aed-ac55-8675b67ef138/5"
          ],
          "outputTruncated": false,
          "configurationDigest": "88e758ad4b04f0e7fc3ab8064d7de7a806bee0ba66d34673989d1648a24706dd",
          "workspaceSnapshotSha256": "897925b656df01f35998ff3d7c9ab57e16548e7fd0a93f5ccf22134a9add434f"
        },
        "task_id": "43a93393-443b-4756-a5f2-4108550345fc",
        "change_id": "73c59183-cd53-4aa0-831d-1a6a65710b64",
        "project_id": "6e2a61bf-2277-4a14-97cd-8099d2ccb7fe",
        "receipt_id": "f1200534-b30f-4815-8c12-00f0fcca3d0c"
      },
      {
        "fence": 9,
        "digest": "bacbb0d12953c2c87c95bff1d1d3e90e2ceb0d5d0cf50ec822d5c7389c0eecf2",
        "run_id": "d7c80e19-3567-4262-954b-9179de7edf0d",
        "content": {
          "phase": "final",
          "runId": "fa9184d8-a197-41d1-b80b-de200c9b59de",
          "schema": 1,
          "signal": null,
          "stderr": "----------------------------------------------------------------------\nRan 4 tests in 30.155s\n\nOK\n",
          "stdout": "__SDD_TEST_RESULT__{\"tests_run\": 4, \"failures\": 0, \"errors\": 0, \"skipped\": 0, \"expected_failures\": 0, \"unexpected_successes\": 0}\n",
          "taskId": "43a93393-443b-4756-a5f2-4108550345fc",
          "checkId": "test_1e178b5c5da34604b23adbe436422a76",
          "outcome": "passed",
          "exitCode": 0,
          "startedAt": "2026-12-16T16:55:37.157Z",
          "workspace": "/home/pedro/proyectos visual studio code/plugin_sdd",
          "finishedAt": "2026-12-16T16:56:09.652Z",
          "stderrSha256": "5ad857f4f226580770ad8d275acd75820d938f6cbf30aae3157d35ff9d9a0486",
          "stdoutSha256": "1a0a8c01e304ca012e9489f88b465262ad42720bb6d5b2217844908f09d1f661",
          "commandSha256": "1c8894758f72b6ac7dbbae57f4ca8b6db6ff2965c466478b2bf60c8746ad410d",
          "snapshotPaths": [
            "gui_smoke_20261201",
            "plugin_sdd_v02-main/src/extension.ts",
            "plugin_sdd_v02-main/src/mcp/requirementsMcpClient.ts",
            "plugin_sdd_v02-main/src/mcp/sddFlowInventoryClient.ts",
            "plugin_sdd_v02-main/src/mcp/sddFlowInventoryContract.ts",
            "plugin_sdd_v02-main/src/ui/cascadeGeneration.ts",
            "plugin_sdd_v02-main/src/ui/markdownRenderer.ts",
            "plugin_sdd_v02-main/src/ui/requirementsCanvas.ts",
            "plugin_sdd_v02-main/src/ui/requirementsTelemetry.ts",
            "plugin_sdd_v02-main/src/ui/sddRequirementsView.ts",
            "tests/sdd/07f07ff5-dd07-48e4-8e31-1a18d1fae1bd/7",
            "tests/sdd/43a93393-443b-4756-a5f2-4108550345fc/9",
            "tests/sdd/86cd481a-4d5e-4be7-9dfd-5fa298eaaaa2/8",
            "tests/sdd/de56ce7a-a71c-4aed-ac55-8675b67ef138/8"
          ],
          "outputTruncated": false,
          "configurationDigest": "502aca3259c10866e3bd998e0ac4f046dddbde2e50d1f8eebdb21a53afc156a1",
          "workspaceSnapshotSha256": "7114136c69be7ee76a582fb3be11d4a91c7d7ac37e9d9741588f6d10f59cdbcf"
        },
        "task_id": "43a93393-443b-4756-a5f2-4108550345fc",
        "change_id": "73c59183-cd53-4aa0-831d-1a6a65710b64",
        "project_id": "6e2a61bf-2277-4a14-97cd-8099d2ccb7fe",
        "receipt_id": "fa9184d8-a197-41d1-b80b-de200c9b59de"
      }
    ],
    "VerificationStep": [],
    "VerificationReport": [
      {
        "title": "Host execution verification",
        "status": "passed",
        "summary": "4 tasks completed with trusted host checks",
        "change_id": "73c59183-cd53-4aa0-831d-1a6a65710b64",
        "created_at": "2026-12-16T20:51:08.697929+00:00",
        "project_id": "6e2a61bf-2277-4a14-97cd-8099d2ccb7fe",
        "report_key": "HOST-d7c80e19-3567-4262-954b-9179de7edf0d",
        "verified_by": "trusted-host-broker",
        "completed_at": "2026-12-16T20:51:08.726488+00:00",
        "task_plan_id": null,
        "metadata_json": {
          "receipt_ids": [
            "0466e953-964c-4d95-a2ee-7ee315fc4f22",
            "0a568d2f-a506-48f6-965e-54a1495e1068",
            "174b167d-e5a6-4929-a008-303d15c7f4a4",
            "4491873a-a64e-41a6-a689-6eb90437d6be",
            "4d29ab0e-cb63-4ebc-8341-96ad91ed1559",
            "5d994f9b-93a9-42cd-befa-773ca7de21d5",
            "6112e9e0-fb6a-4662-bd53-3e57b0c31b53",
            "85c8f03d-3a22-4a41-bf17-2437f95251c5",
            "8bdbe2b2-b39a-402b-8bfe-89f00b69eeeb",
            "a9ccf987-f9ac-4a7e-9f6a-025d527a0d80",
            "bc1adaaf-ff81-4b3c-a25f-aee7cd10f237",
            "ceb671be-f274-42dc-9c92-4e23bab00a56",
            "ecfdc07c-8217-47c7-9f7c-beee83b3bd1f",
            "f1200534-b30f-4815-8c12-00f0fcca3d0c",
            "fa9184d8-a197-41d1-b80b-de200c9b59de"
          ],
          "execution_run_id": "d7c80e19-3567-4262-954b-9179de7edf0d"
        },
        "current_version": 1,
        "verification_report_id": "b8fbbcc6-fb0a-456d-8936-5c5c54344cff"
      }
    ],
    "ArchitectureDecision": [],
    "ImplementationProgress": [],
    "TestPreparationEvidence": [
      {
        "digest": "aff04a185bbecd2a80ae9c6c3a181e3fb585aa41fec92cd6a6258b5441b243cb",
        "content": {
          "runner": "python-unittest-v1",
          "runners": {
            "183a2c3e-134b-4e45-ab1c-08a1ec6e289d": "python_unittest"
          },
          "artifacts": [
            {
              "path": "tests/sdd/86cd481a-4d5e-4be7-9dfd-5fa298eaaaa2/6/test_183a2c3e134b4e45ab1c08a1ec6e289d.py",
              "sha256": "504797216027c72b12ecb9cf6f65bb9750e41e6214f20d10bcf2ca228eed8c6f",
              "test_revision_id": "183a2c3e-134b-4e45-ab1c-08a1ec6e289d"
            }
          ],
          "generation": 6,
          "catalog_digest": "b3cefe75a15a7c8455d6f8f39ff0e9bbfb011111094807b779b0cab59a2908bd",
          "preparation_id": "032ee18a-04d9-4390-bfd0-b7ef6fdbf6f7",
          "initial_results": [
            {
              "origin": "host_script",
              "outcome": "passed",
              "tests_run": 3,
              "receipt_id": "3c01bb41-2579-40c8-9b2a-7d5101fea070",
              "stderr_sha256": "81daa44d196a42d903bb7d4cd9ddc471687a7f2afe2c3ec68b67bba1b4e1d697",
              "stdout_sha256": "20eb29689f91f7766e7dbeae06664b1b86dcdb0d1320612165cdc12855c44e82",
              "classification": "existing_behavior",
              "test_revision_id": "183a2c3e-134b-4e45-ab1c-08a1ec6e289d",
              "workspace_snapshot_sha256": "25aae2b08a3f59f16ba284a071ecb266acd0b7bbd3654b7ec7a3fbb2ba0529b6"
            }
          ],
          "author_session_id": "573b0e83-ea1b-4fdd-9715-4950b2b5ab48",
          "configuration_digest": "fd5fc6c240fceef9da1346afd9255c04de8f642d1feba672f5c351e26a4efc26"
        },
        "created_at": "2026-12-16T16:36:35.561079+00:00",
        "preparation_id": "032ee18a-04d9-4390-bfd0-b7ef6fdbf6f7"
      },
      {
        "digest": "3fa6e83286ae57dd17a67d358a05d0f6c7b438f343ec182dfd3917037b0a7554",
        "content": {
          "runner": "python-unittest-v1",
          "runners": {
            "c060a7b2-c802-4c16-b545-84b8a8f443a9": "python_unittest"
          },
          "artifacts": [
            {
              "path": "tests/sdd/07f07ff5-dd07-48e4-8e31-1a18d1fae1bd/5/test_c060a7b2c8024c16b54584b8a8f443a9.py",
              "sha256": "209f10473661fbb9db1e10608fab952b14fb6b0d5fe46bbfe6ae203524826951",
              "test_revision_id": "c060a7b2-c802-4c16-b545-84b8a8f443a9"
            }
          ],
          "generation": 5,
          "catalog_digest": "e869a9162cb7c3e27e79e98647f2ad0a5380e3f450c88e8be60ac0d43d22a296",
          "preparation_id": "03a60e2e-c510-48dc-8b1d-99b68323881e",
          "initial_results": [
            {
              "origin": "host_script",
              "outcome": "passed",
              "tests_run": 5,
              "receipt_id": "d7af08d1-446f-425b-9add-762f9dab7492",
              "stderr_sha256": "bd7a2c3dccdce159274c1dd2845f99b48635fa6824795f18d113de475cbbd0d2",
              "stdout_sha256": "7ad9dcb704e60354b86251692ff15fbac95fa6f2ac3f958ec0b961719e560c16",
              "classification": "existing_behavior",
              "test_revision_id": "c060a7b2-c802-4c16-b545-84b8a8f443a9",
              "workspace_snapshot_sha256": "2b18a2c334b4f2640ec5fefdaaf5c5e0aaabf6cb2b4b8477c3d812b4d3eae286"
            }
          ],
          "author_session_id": "80204fa2-0ae9-4425-a7c1-7139bb91165c",
          "configuration_digest": "fd5fc6c240fceef9da1346afd9255c04de8f642d1feba672f5c351e26a4efc26"
        },
        "created_at": "2026-12-16T16:40:00.766316+00:00",
        "preparation_id": "03a60e2e-c510-48dc-8b1d-99b68323881e"
      },
      {
        "digest": "852e851f1034cf6016f7fd66dddf51ef09fa3d8ad0aa7f16c8f267dfe5b9fde8",
        "content": {
          "runner": "python-unittest-v1",
          "runners": {
            "122fb953-e1ec-40ce-863f-b749a0917092": "python_unittest"
          },
          "artifacts": [
            {
              "path": "tests/sdd/de56ce7a-a71c-4aed-ac55-8675b67ef138/1/test_122fb953e1ec40ce863fb749a0917092.py",
              "sha256": "a7277aa308991acf4b2a5853e5ca26f3ab411094a5075a2577b6ab1a8dfe8f1b",
              "test_revision_id": "122fb953-e1ec-40ce-863f-b749a0917092"
            }
          ],
          "generation": 1,
          "catalog_digest": "9472c0ccc42c1b90fa7d7f3ef212bb99d98b160894ba51d80d4e3657d4d6e8d8",
          "preparation_id": "0dfbea65-c611-412b-b84f-0cbf14d269a3",
          "initial_results": [
            {
              "origin": "host_script",
              "outcome": "failed",
              "tests_run": 1,
              "receipt_id": "d2750cfb-6595-4e25-a44c-1f0c5ee0b7db",
              "stderr_sha256": "3befd8571e7fc5e15bf8ac758dcc40c7f7baa28dbb7839773e8e4e5ef042e744",
              "stdout_sha256": "4a0b57c57884a22b87d8fa8229a7d28be9c43264e9f7f170bba304ec1934dd4d",
              "classification": "functional",
              "test_revision_id": "122fb953-e1ec-40ce-863f-b749a0917092",
              "workspace_snapshot_sha256": "164a52f6b877280f2d10da3f344e6752a025814727ca0b3a6c5a163d97a762c1"
            }
          ],
          "author_session_id": "a0ee3392-bc32-4813-b57d-5bf71d0f6625",
          "configuration_digest": "72124308f229b96c69ca5b96bb98305ffb293d44b120094e0a60877c67791359"
        },
        "created_at": "2026-12-16T06:20:44.883818+00:00",
        "preparation_id": "0dfbea65-c611-412b-b84f-0cbf14d269a3"
      },
      {
        "digest": "2c164062cdd48484f891736cb0a02e0c2811b2af388bf5379215f6180100f443",
        "content": {
          "runner": "python-unittest-v1",
          "runners": {
            "183a2c3e-134b-4e45-ab1c-08a1ec6e289d": "python_unittest"
          },
          "artifacts": [
            {
              "path": "tests/sdd/86cd481a-4d5e-4be7-9dfd-5fa298eaaaa2/2/test_183a2c3e134b4e45ab1c08a1ec6e289d.py",
              "sha256": "94860a9e405a8223dddc6ab0e529b21e8c02f0bcd1d9e7cb30901153f69cd67a",
              "test_revision_id": "183a2c3e-134b-4e45-ab1c-08a1ec6e289d"
            }
          ],
          "generation": 2,
          "catalog_digest": "b3cefe75a15a7c8455d6f8f39ff0e9bbfb011111094807b779b0cab59a2908bd",
          "preparation_id": "187e42ca-009c-453b-90b5-86e2e6d58e68",
          "initial_results": [
            {
              "origin": "host_script",
              "outcome": "failed",
              "tests_run": 1,
              "receipt_id": "84a7e721-c67b-460d-bc5d-9dfa32b41352",
              "stderr_sha256": "0e76f48043aa36577f6f3c916196044d170beb7acfbc37bded0b7c127b787755",
              "stdout_sha256": "4a0b57c57884a22b87d8fa8229a7d28be9c43264e9f7f170bba304ec1934dd4d",
              "classification": "functional",
              "test_revision_id": "183a2c3e-134b-4e45-ab1c-08a1ec6e289d",
              "workspace_snapshot_sha256": "251ec761a71d96044b3203aad52d0b3821002cc469face999b6c9ecbb77748af"
            }
          ],
          "author_session_id": "199635ec-f330-4145-92c7-28922ee6b49c",
          "configuration_digest": "56e3293c084cce90cca0b3d26260c1fe621db85391a41019cfe36afa7dacaedd"
        },
        "created_at": "2026-12-16T07:15:56.750552+00:00",
        "preparation_id": "187e42ca-009c-453b-90b5-86e2e6d58e68"
      },
      {
        "digest": "c369ee2b440eddeaf8766e34f69e94d5edd5bfb26da5d02fc28f29e762238435",
        "content": {
          "runner": "python-unittest-v1",
          "runners": {
            "183a2c3e-134b-4e45-ab1c-08a1ec6e289d": "python_unittest"
          },
          "artifacts": [
            {
              "path": "tests/sdd/86cd481a-4d5e-4be7-9dfd-5fa298eaaaa2/1/test_183a2c3e134b4e45ab1c08a1ec6e289d.py",
              "sha256": "265a7394b1d7c4d481cb3bf6b3ffe1042f23c29cfe8cb91dfc506a334957a783",
              "test_revision_id": "183a2c3e-134b-4e45-ab1c-08a1ec6e289d"
            }
          ],
          "generation": 1,
          "catalog_digest": "b3cefe75a15a7c8455d6f8f39ff0e9bbfb011111094807b779b0cab59a2908bd",
          "preparation_id": "2bc959e5-53c6-4dd4-b75f-b876302d2ded",
          "initial_results": [
            {
              "origin": "host_script",
              "outcome": "failed",
              "tests_run": 2,
              "receipt_id": "9df2efa3-2321-4079-ade5-2d36734005d2",
              "stderr_sha256": "c00310c27d3ceb41b36ca2030e82a0eb35e8dbb8afc399599f5830954c981312",
              "stdout_sha256": "2fc97ca81fa39af75b5328cf22137425f469f6cae25a9833874fc13313d9fd70",
              "classification": "functional",
              "test_revision_id": "183a2c3e-134b-4e45-ab1c-08a1ec6e289d",
              "workspace_snapshot_sha256": "1cc3deb6c2bda82c40b05ffc9806292b1d21417afb43e5eacc3d62d73f12c78c"
            }
          ],
          "author_session_id": "11d1d1d3-2469-4e9e-a975-9f8d990c6322",
          "configuration_digest": "72124308f229b96c69ca5b96bb98305ffb293d44b120094e0a60877c67791359"
        },
        "created_at": "2026-12-16T06:18:25.259793+00:00",
        "preparation_id": "2bc959e5-53c6-4dd4-b75f-b876302d2ded"
      },
      {
        "digest": "8f1576cfa7b69e05702ecd383cb4ff0d657467682095e654971c61d6e3e63543",
        "content": {
          "runner": "python-unittest-v1",
          "runners": {
            "122fb953-e1ec-40ce-863f-b749a0917092": "python_unittest"
          },
          "artifacts": [
            {
              "path": "tests/sdd/de56ce7a-a71c-4aed-ac55-8675b67ef138/4/test_122fb953e1ec40ce863fb749a0917092.py",
              "sha256": "5842d38a01dffbbfbc33511ebfab168e788c2544c39d371949ebe047edd1ad7b",
              "test_revision_id": "122fb953-e1ec-40ce-863f-b749a0917092"
            }
          ],
          "generation": 4,
          "catalog_digest": "9472c0ccc42c1b90fa7d7f3ef212bb99d98b160894ba51d80d4e3657d4d6e8d8",
          "preparation_id": "3a35b6cd-bb7a-478e-a286-ee655455ad64",
          "initial_results": [
            {
              "origin": "host_script",
              "outcome": "failed",
              "tests_run": 1,
              "receipt_id": "29825b9f-b7cd-4891-b575-12f6da4325bd",
              "stderr_sha256": "1d87224eb6cbcf8b85385f4c50ec4a2adefa08cc8ef772694abd10f863701f5e",
              "stdout_sha256": "4a0b57c57884a22b87d8fa8229a7d28be9c43264e9f7f170bba304ec1934dd4d",
              "classification": "functional",
              "test_revision_id": "122fb953-e1ec-40ce-863f-b749a0917092",
              "workspace_snapshot_sha256": "1c583c1dce624ce58e212d096a996b96e9b1a756600675c26398632d9336b61b"
            }
          ],
          "author_session_id": "a1dc8b30-c030-46af-9928-1e9440523315",
          "configuration_digest": "3fe1a2935176f3ef11944435f0248c59f80ce9152c3bea21e30fef6bbece6f86"
        },
        "created_at": "2026-12-16T07:31:34.666220+00:00",
        "preparation_id": "3a35b6cd-bb7a-478e-a286-ee655455ad64"
      },
      {
        "digest": "5a7c4c2656118fa259bca9a8417c5dbe017069254286b0460f69b334459ff1bc",
        "content": {
          "runner": "python-unittest-v1",
          "runners": {
            "183a2c3e-134b-4e45-ab1c-08a1ec6e289d": "python_unittest"
          },
          "artifacts": [
            {
              "path": "tests/sdd/86cd481a-4d5e-4be7-9dfd-5fa298eaaaa2/4/test_183a2c3e134b4e45ab1c08a1ec6e289d.py",
              "sha256": "39da9e9337809d60b8daa74a05e0db4bcc33641fb149265ab77a1b3d869906d1",
              "test_revision_id": "183a2c3e-134b-4e45-ab1c-08a1ec6e289d"
            }
          ],
          "generation": 4,
          "catalog_digest": "b3cefe75a15a7c8455d6f8f39ff0e9bbfb011111094807b779b0cab59a2908bd",
          "preparation_id": "4a13b054-f2ee-48fc-9f99-ce8b2b8575f4",
          "initial_results": [
            {
              "origin": "host_script",
              "outcome": "failed",
              "tests_run": 3,
              "receipt_id": "b8e796de-5887-493c-a7d5-7d0653c4cd5e",
              "stderr_sha256": "7dec4f0d5ef77f7907d4616d06e84d912da96a29e6cfa12228a9f1da769f902c",
              "stdout_sha256": "c16b4600dc2cd8ae38adbf5598fba4a0bb8dcbdb640efff84f39e1e2efab78a4",
              "classification": "functional",
              "test_revision_id": "183a2c3e-134b-4e45-ab1c-08a1ec6e289d",
              "workspace_snapshot_sha256": "97b41cb0a1a7014635f625ea88605382e3495996d07acc9e9594c98594f32670"
            }
          ],
          "author_session_id": "a936f367-af4f-43c2-bdac-a31f8f1ad661",
          "configuration_digest": "3fe1a2935176f3ef11944435f0248c59f80ce9152c3bea21e30fef6bbece6f86"
        },
        "created_at": "2026-12-16T07:30:18.119262+00:00",
        "preparation_id": "4a13b054-f2ee-48fc-9f99-ce8b2b8575f4"
      },
      {
        "digest": "e7e921568579d31e07ea93e42f306b317a9c3bbca2f051efb2b97751e345bc29",
        "content": {
          "runner": "python-unittest-v1",
          "runners": {
            "122fb953-e1ec-40ce-863f-b749a0917092": "python_unittest"
          },
          "artifacts": [
            {
              "path": "tests/sdd/de56ce7a-a71c-4aed-ac55-8675b67ef138/7/test_122fb953e1ec40ce863fb749a0917092.py",
              "sha256": "6e2ab65ff8f44b23b786f3cbb2e46f50e9fbf2871799db95099f17481c79f573",
              "test_revision_id": "122fb953-e1ec-40ce-863f-b749a0917092"
            }
          ],
          "generation": 7,
          "catalog_digest": "9472c0ccc42c1b90fa7d7f3ef212bb99d98b160894ba51d80d4e3657d4d6e8d8",
          "preparation_id": "52fa361a-30aa-4162-b25a-8ac8b2019e7a",
          "initial_results": [
            {
              "origin": "host_script",
              "outcome": "passed",
              "tests_run": 6,
              "receipt_id": "d9c6f309-af12-48e8-a689-9c437ae925b9",
              "stderr_sha256": "8510322092986247400477ed6d2e7677908bc26067587f1528b22408e9ec8f06",
              "stdout_sha256": "61d41be522277262891a2c25f61734dba6e5d7166aaf33f68d9ff6df1e8374b5",
              "classification": "existing_behavior",
              "test_revision_id": "122fb953-e1ec-40ce-863f-b749a0917092",
              "workspace_snapshot_sha256": "aad60900e62adc5e3e7f3e8fd571a4a6d1f8c5b9a3cc606daf73fc12065f0b6d"
            }
          ],
          "author_session_id": "137c27f3-c4b6-4a84-9f41-9756b6281670",
          "configuration_digest": "940ab337126c6e092fee42ce2f6ca1db109b92893aa78b0b9680ba62480445f9"
        },
        "created_at": "2026-12-16T16:49:05.159251+00:00",
        "preparation_id": "52fa361a-30aa-4162-b25a-8ac8b2019e7a"
      },
      {
        "digest": "b9476b10a359a01edf219543011021d463aa19c2e08e09cd281e8f92db7e1cfc",
        "content": {
          "runner": "python-unittest-v1",
          "runners": {
            "183a2c3e-134b-4e45-ab1c-08a1ec6e289d": "python_unittest"
          },
          "artifacts": [
            {
              "path": "tests/sdd/86cd481a-4d5e-4be7-9dfd-5fa298eaaaa2/8/test_183a2c3e134b4e45ab1c08a1ec6e289d.py",
              "sha256": "504797216027c72b12ecb9cf6f65bb9750e41e6214f20d10bcf2ca228eed8c6f",
              "test_revision_id": "183a2c3e-134b-4e45-ab1c-08a1ec6e289d"
            }
          ],
          "generation": 8,
          "catalog_digest": "b3cefe75a15a7c8455d6f8f39ff0e9bbfb011111094807b779b0cab59a2908bd",
          "preparation_id": "5a461477-290b-4b40-9231-6809022a6a34",
          "initial_results": [
            {
              "origin": "host_script",
              "outcome": "passed",
              "tests_run": 3,
              "receipt_id": "fe13bac2-9c83-43c8-b71d-8931ba36e862",
              "stderr_sha256": "0bd966c74a350fe6724861df3dffd49e78bc75c1c3baccdeee677cba2742a1bf",
              "stdout_sha256": "20eb29689f91f7766e7dbeae06664b1b86dcdb0d1320612165cdc12855c44e82",
              "classification": "existing_behavior",
              "test_revision_id": "183a2c3e-134b-4e45-ab1c-08a1ec6e289d",
              "workspace_snapshot_sha256": "ec39d416d854b0b332b9a860c563372924dbf31cc082a429f135f6f66a324e51"
            }
          ],
          "author_session_id": "573b0e83-ea1b-4fdd-9715-4950b2b5ab48",
          "configuration_digest": "502aca3259c10866e3bd998e0ac4f046dddbde2e50d1f8eebdb21a53afc156a1"
        },
        "created_at": "2026-12-16T16:53:24.779786+00:00",
        "preparation_id": "5a461477-290b-4b40-9231-6809022a6a34"
      },
      {
        "digest": "9fedd5f79de19e161ac6864ba24e6eb0d63d89cd23090d3906f762ff4c8374fe",
        "content": {
          "runner": "python-unittest-v1",
          "runners": {
            "c060a7b2-c802-4c16-b545-84b8a8f443a9": "python_unittest"
          },
          "artifacts": [
            {
              "path": "tests/sdd/07f07ff5-dd07-48e4-8e31-1a18d1fae1bd/3/test_c060a7b2c8024c16b54584b8a8f443a9.py",
              "sha256": "e4d7b6885d6e81436d4b37159a963c3c93f859720a5a9de9dbcb95686ac4b0b4",
              "test_revision_id": "c060a7b2-c802-4c16-b545-84b8a8f443a9"
            }
          ],
          "generation": 3,
          "catalog_digest": "e869a9162cb7c3e27e79e98647f2ad0a5380e3f450c88e8be60ac0d43d22a296",
          "preparation_id": "68456dd2-cfa2-4a54-8343-5ca9091d9d45",
          "initial_results": [
            {
              "origin": "host_script",
              "outcome": "failed",
              "tests_run": 5,
              "receipt_id": "7df86a27-dede-40ea-873f-ff7d18c73dec",
              "stderr_sha256": "137af1b52ba5c8cc9d37406bbc095499cfac62f2b1111d289b763b38be020c81",
              "stdout_sha256": "fffa2130925c061f55d06ba286b5020444ddff71b4a3d4e8c1f46da61bf28978",
              "classification": "functional",
              "test_revision_id": "c060a7b2-c802-4c16-b545-84b8a8f443a9",
              "workspace_snapshot_sha256": "461be5099a9ed700f735b54fa9f0340806740ee4e983e12301a9d25bb7383e3a"
            }
          ],
          "author_session_id": "4069a79f-0bb5-43e8-b33e-4ece7c3692f9",
          "configuration_digest": "3fe1a2935176f3ef11944435f0248c59f80ce9152c3bea21e30fef6bbece6f86"
        },
        "created_at": "2026-12-16T07:32:26.516976+00:00",
        "preparation_id": "68456dd2-cfa2-4a54-8343-5ca9091d9d45"
      },
      {
        "digest": "2686393b24f34de5db73ddeb9d6d36897aba0062c7c9366d39d92e3d0c14a540",
        "content": {
          "runner": "python-unittest-v1",
          "runners": {
            "122fb953-e1ec-40ce-863f-b749a0917092": "python_unittest"
          },
          "artifacts": [
            {
              "path": "tests/sdd/de56ce7a-a71c-4aed-ac55-8675b67ef138/5/test_122fb953e1ec40ce863fb749a0917092.py",
              "sha256": "6e2ab65ff8f44b23b786f3cbb2e46f50e9fbf2871799db95099f17481c79f573",
              "test_revision_id": "122fb953-e1ec-40ce-863f-b749a0917092"
            }
          ],
          "generation": 5,
          "catalog_digest": "9472c0ccc42c1b90fa7d7f3ef212bb99d98b160894ba51d80d4e3657d4d6e8d8",
          "preparation_id": "6e884011-b93b-4083-b89d-ca0190400fea",
          "initial_results": [
            {
              "origin": "host_script",
              "outcome": "failed",
              "tests_run": 6,
              "receipt_id": "24984abc-3859-46ba-99af-0f4fe3369086",
              "stderr_sha256": "1a9b8360f923066aeac1a47b640cc183c1b4157a6997b92c8e12ee8c0f5d15cc",
              "stdout_sha256": "6359154d5e165d1179ba383ba87afb5c3705d3779673f755d76f8e59fe813943",
              "classification": "functional",
              "test_revision_id": "122fb953-e1ec-40ce-863f-b749a0917092",
              "workspace_snapshot_sha256": "fb67ee282aa85fdce8c4a2c5c90c32fda36e510f3d82a6b4c276301a4d3d6eac"
            }
          ],
          "author_session_id": "137c27f3-c4b6-4a84-9f41-9756b6281670",
          "configuration_digest": "88e758ad4b04f0e7fc3ab8064d7de7a806bee0ba66d34673989d1648a24706dd"
        },
        "created_at": "2026-12-16T07:40:27.162351+00:00",
        "preparation_id": "6e884011-b93b-4083-b89d-ca0190400fea"
      },
      {
        "digest": "3ea30c84e78aef81ebac49cc053d15f9b13f57c83e56563cff34ec79678eeeac",
        "content": {
          "runner": "python-unittest-v1",
          "runners": {
            "c060a7b2-c802-4c16-b545-84b8a8f443a9": "python_unittest"
          },
          "artifacts": [
            {
              "path": "tests/sdd/07f07ff5-dd07-48e4-8e31-1a18d1fae1bd/4/test_c060a7b2c8024c16b54584b8a8f443a9.py",
              "sha256": "209f10473661fbb9db1e10608fab952b14fb6b0d5fe46bbfe6ae203524826951",
              "test_revision_id": "c060a7b2-c802-4c16-b545-84b8a8f443a9"
            }
          ],
          "generation": 4,
          "catalog_digest": "e869a9162cb7c3e27e79e98647f2ad0a5380e3f450c88e8be60ac0d43d22a296",
          "preparation_id": "720c6da2-7436-4452-84bb-ca76b5537431",
          "initial_results": [
            {
              "origin": "host_script",
              "outcome": "failed",
              "tests_run": 5,
              "receipt_id": "3ad4aa37-afb4-41e5-88d5-0ce491906d04",
              "stderr_sha256": "2fb7f001e8dc6ccecd8dee2336961bee3b2cb3f6eb15522383e9626322bd05c4",
              "stdout_sha256": "cd3d812dfc40a86e651de3fc3c8a9075d4881df7bc7593426910183d340c2329",
              "classification": "functional",
              "test_revision_id": "c060a7b2-c802-4c16-b545-84b8a8f443a9",
              "workspace_snapshot_sha256": "30b42a20762baf2c7a463c69d315beb79623e55acfa2648324021de78b1c85cc"
            }
          ],
          "author_session_id": "80204fa2-0ae9-4425-a7c1-7139bb91165c",
          "configuration_digest": "88e758ad4b04f0e7fc3ab8064d7de7a806bee0ba66d34673989d1648a24706dd"
        },
        "created_at": "2026-12-16T07:41:37.230307+00:00",
        "preparation_id": "720c6da2-7436-4452-84bb-ca76b5537431"
      },
      {
        "digest": "bf44cb6091019b4750726c88d55619562e6ddd61bff7cfd7d326af2b8f6a5e99",
        "content": {
          "runner": "python-unittest-v1",
          "runners": {
            "122fb953-e1ec-40ce-863f-b749a0917092": "python_unittest"
          },
          "artifacts": [
            {
              "path": "tests/sdd/de56ce7a-a71c-4aed-ac55-8675b67ef138/8/test_122fb953e1ec40ce863fb749a0917092.py",
              "sha256": "6e2ab65ff8f44b23b786f3cbb2e46f50e9fbf2871799db95099f17481c79f573",
              "test_revision_id": "122fb953-e1ec-40ce-863f-b749a0917092"
            }
          ],
          "generation": 8,
          "catalog_digest": "9472c0ccc42c1b90fa7d7f3ef212bb99d98b160894ba51d80d4e3657d4d6e8d8",
          "preparation_id": "99ec60ae-d58e-4a44-9c8e-eb4f40146666",
          "initial_results": [
            {
              "origin": "host_script",
              "outcome": "passed",
              "tests_run": 6,
              "receipt_id": "3806eb88-788c-4d64-b474-331746293597",
              "stderr_sha256": "31936085adc5d3f33516425e565a7f1c561c9b3cf3db806aff4867b282faff32",
              "stdout_sha256": "61d41be522277262891a2c25f61734dba6e5d7166aaf33f68d9ff6df1e8374b5",
              "classification": "existing_behavior",
              "test_revision_id": "122fb953-e1ec-40ce-863f-b749a0917092",
              "workspace_snapshot_sha256": "fec524f75a8d476286da31c44e3919a5e7c9fb4d72d8f151fdfffb94899744ae"
            }
          ],
          "author_session_id": "137c27f3-c4b6-4a84-9f41-9756b6281670",
          "configuration_digest": "502aca3259c10866e3bd998e0ac4f046dddbde2e50d1f8eebdb21a53afc156a1"
        },
        "created_at": "2026-12-16T16:53:50.920307+00:00",
        "preparation_id": "99ec60ae-d58e-4a44-9c8e-eb4f40146666"
      },
      {
        "digest": "205dc164e697684d053cd0ef930cdb3dd00aada68089762ccc1a1d65dfa542bc",
        "content": {
          "runner": "python-unittest-v1",
          "runners": {
            "c060a7b2-c802-4c16-b545-84b8a8f443a9": "python_unittest"
          },
          "artifacts": [
            {
              "path": "tests/sdd/07f07ff5-dd07-48e4-8e31-1a18d1fae1bd/2/test_c060a7b2c8024c16b54584b8a8f443a9.py",
              "sha256": "ccbe85de8df9c58a40316a336c178f14d6ed76dd8e7134a280cdbf91d6b9f206",
              "test_revision_id": "c060a7b2-c802-4c16-b545-84b8a8f443a9"
            }
          ],
          "generation": 2,
          "catalog_digest": "e869a9162cb7c3e27e79e98647f2ad0a5380e3f450c88e8be60ac0d43d22a296",
          "preparation_id": "9c285ad8-dbae-49a6-bb22-1b61a5a6638d",
          "initial_results": [
            {
              "origin": "host_script",
              "outcome": "failed",
              "tests_run": 4,
              "receipt_id": "964b16a6-ea37-45cd-8440-d322024db5cc",
              "stderr_sha256": "27c1fb36d19b90f826806849d9491eb6de334f9e89c1cda8bbfd8996ad7bf0ae",
              "stdout_sha256": "56ef1259eec6f64c2b924083f688143cb88def9ca2a6246a0475e8e6e332896a",
              "classification": "functional",
              "test_revision_id": "c060a7b2-c802-4c16-b545-84b8a8f443a9",
              "workspace_snapshot_sha256": "e27990e5376bf7466fb1c13dc10da4f7279505a21a4ee0f91fa92d0cc3c2b2dd"
            }
          ],
          "author_session_id": "ddcc13af-ea73-41a1-8618-7781a3959467",
          "configuration_digest": "d3c275d4a98cfaf5d1342388e8d4cbb0d1b0ff1eafb3a9d7bab99183bdbb03c1"
        },
        "created_at": "2026-12-16T07:25:36.448187+00:00",
        "preparation_id": "9c285ad8-dbae-49a6-bb22-1b61a5a6638d"
      },
      {
        "digest": "8a7bb2f63ea7b86953180fe3554e41e1814cb445c9a69c99b5f8d1e4a3426ac9",
        "content": {
          "runner": "python-unittest-v1",
          "runners": {
            "122fb953-e1ec-40ce-863f-b749a0917092": "python_unittest"
          },
          "artifacts": [
            {
              "path": "tests/sdd/de56ce7a-a71c-4aed-ac55-8675b67ef138/6/test_122fb953e1ec40ce863fb749a0917092.py",
              "sha256": "6e2ab65ff8f44b23b786f3cbb2e46f50e9fbf2871799db95099f17481c79f573",
              "test_revision_id": "122fb953-e1ec-40ce-863f-b749a0917092"
            }
          ],
          "generation": 6,
          "catalog_digest": "9472c0ccc42c1b90fa7d7f3ef212bb99d98b160894ba51d80d4e3657d4d6e8d8",
          "preparation_id": "c47249f1-08ed-446d-9683-b522a9e031fa",
          "initial_results": [
            {
              "origin": "host_script",
              "outcome": "passed",
              "tests_run": 6,
              "receipt_id": "af24e7c1-06ef-41c9-8a88-225bad8be8b6",
              "stderr_sha256": "d226e6f698f25073c1db04818abb5bb4b9b22f5d53ad0ee79d5d79c2a992e6e3",
              "stdout_sha256": "61d41be522277262891a2c25f61734dba6e5d7166aaf33f68d9ff6df1e8374b5",
              "classification": "existing_behavior",
              "test_revision_id": "122fb953-e1ec-40ce-863f-b749a0917092",
              "workspace_snapshot_sha256": "151beb737d1a9f81a9bf0bac3c7d99e200ed0410b2647d86d1f9a23f6058d227"
            }
          ],
          "author_session_id": "137c27f3-c4b6-4a84-9f41-9756b6281670",
          "configuration_digest": "fd5fc6c240fceef9da1346afd9255c04de8f642d1feba672f5c351e26a4efc26"
        },
        "created_at": "2026-12-16T16:37:01.891343+00:00",
        "preparation_id": "c47249f1-08ed-446d-9683-b522a9e031fa"
      },
      {
        "digest": "633d9edb85c99b3a60a70fcdfd47b36b552ecfd761a43947c9544861420e2900",
        "content": {
          "runner": "python-unittest-v1",
          "runners": {
            "1e178b5c-5da3-4604-b23a-dbe436422a76": "python_unittest"
          },
          "artifacts": [
            {
              "path": "tests/sdd/43a93393-443b-4756-a5f2-4108550345fc/5/test_1e178b5c5da34604b23adbe436422a76.py",
              "sha256": "e546e0ae1fb1519460a6986cafcc320547d046a0dcce7e81b2ab0fd5d43a67af",
              "test_revision_id": "1e178b5c-5da3-4604-b23a-dbe436422a76"
            }
          ],
          "generation": 5,
          "catalog_digest": "51ef28e3504a8b681664a120d35b592ce52aa84a22ab961b7da8e51356ca857b",
          "preparation_id": "c883b9c2-7caf-404c-b6a9-2960579c5c78",
          "initial_results": [
            {
              "origin": "host_script",
              "outcome": "failed",
              "tests_run": 1,
              "receipt_id": "8a52e137-c69f-42c8-9ef3-74ec733a75a4",
              "stderr_sha256": "11ec7a9614404840cb1ae534cbfeb1979bfcef36d50c0fe7254d16b772fd4eda",
              "stdout_sha256": "4a0b57c57884a22b87d8fa8229a7d28be9c43264e9f7f170bba304ec1934dd4d",
              "classification": "functional",
              "test_revision_id": "1e178b5c-5da3-4604-b23a-dbe436422a76",
              "workspace_snapshot_sha256": "0bd279adcc3f89a191563f5d9a3496aa496e0d6484862d3eac905dcb0e5376ae"
            }
          ],
          "author_session_id": "d70469be-c869-4dd8-a2c6-5d5cf7c1c320",
          "configuration_digest": "88e758ad4b04f0e7fc3ab8064d7de7a806bee0ba66d34673989d1648a24706dd"
        },
        "created_at": "2026-12-16T07:44:20.027025+00:00",
        "preparation_id": "c883b9c2-7caf-404c-b6a9-2960579c5c78"
      },
      {
        "digest": "158593b3a899a58d4a46b51a01d403fa012c8b1d1fc74d17ee56529f341d26e8",
        "content": {
          "runner": "python-unittest-v1",
          "runners": {
            "1e178b5c-5da3-4604-b23a-dbe436422a76": "python_unittest"
          },
          "artifacts": [
            {
              "path": "tests/sdd/43a93393-443b-4756-a5f2-4108550345fc/7/test_1e178b5c5da34604b23adbe436422a76.py",
              "sha256": "354a32c3c9a4c7a88e914665e2dcce1695f00097d485fd12bd0e90b9368b924f",
              "test_revision_id": "1e178b5c-5da3-4604-b23a-dbe436422a76"
            }
          ],
          "generation": 7,
          "catalog_digest": "51ef28e3504a8b681664a120d35b592ce52aa84a22ab961b7da8e51356ca857b",
          "preparation_id": "c99b6a86-9fab-4c10-9fdd-4645cd3a62a7",
          "initial_results": [
            {
              "origin": "host_script",
              "outcome": "failed",
              "tests_run": 4,
              "receipt_id": "19e225ad-fa53-4bf7-8706-9f4fd6a60800",
              "stderr_sha256": "003a29961c7b9bdb01c1f3c7a86cbd386418876ffee4a10b7de021b39d554704",
              "stdout_sha256": "c046a7ed0559510ca5835edac2e6f9e05687c4eb7a26a7cbd66178cad63185cd",
              "classification": "functional",
              "test_revision_id": "1e178b5c-5da3-4604-b23a-dbe436422a76",
              "workspace_snapshot_sha256": "ab62b75b6e3e44fdae0cc6df60b5ecf4f3fa3c093b9a7c987484f4fd73554f12"
            }
          ],
          "author_session_id": "1147e714-f25a-4b69-8ede-531ddf4a4080",
          "configuration_digest": "fd5fc6c240fceef9da1346afd9255c04de8f642d1feba672f5c351e26a4efc26"
        },
        "created_at": "2026-12-16T16:39:38.610154+00:00",
        "preparation_id": "c99b6a86-9fab-4c10-9fdd-4645cd3a62a7"
      },
      {
        "digest": "9a2be12aa769d42704f64e5c38e323949545d5889f51dede4a997dd2c76c2344",
        "content": {
          "runner": "python-unittest-v1",
          "runners": {
            "c060a7b2-c802-4c16-b545-84b8a8f443a9": "python_unittest"
          },
          "artifacts": [
            {
              "path": "tests/sdd/07f07ff5-dd07-48e4-8e31-1a18d1fae1bd/1/test_c060a7b2c8024c16b54584b8a8f443a9.py",
              "sha256": "b44305c2ba52ea9a04ac5237054f1a18bbd10048a6e3a0b0a7d3b5f27be31d5f",
              "test_revision_id": "c060a7b2-c802-4c16-b545-84b8a8f443a9"
            }
          ],
          "generation": 1,
          "catalog_digest": "e869a9162cb7c3e27e79e98647f2ad0a5380e3f450c88e8be60ac0d43d22a296",
          "preparation_id": "ccf2b097-46ee-4722-bf82-3056bf1d6776",
          "initial_results": [
            {
              "origin": "host_script",
              "outcome": "failed",
              "tests_run": 5,
              "receipt_id": "ec0be3a3-97b4-4506-ba85-4827ba8978aa",
              "stderr_sha256": "2f2319e9650d8dcad115baa4201d3cae39c903619e2e9ecd53de9903cc9e3fc3",
              "stdout_sha256": "fffa2130925c061f55d06ba286b5020444ddff71b4a3d4e8c1f46da61bf28978",
              "classification": "functional",
              "test_revision_id": "c060a7b2-c802-4c16-b545-84b8a8f443a9",
              "workspace_snapshot_sha256": "837d72045d7f9c52d487cfeec766749067408eb4606c5c94edb5e5fa32b82b0d"
            }
          ],
          "author_session_id": "48dcb149-2400-400d-b3d6-1db37385bce1",
          "configuration_digest": "72124308f229b96c69ca5b96bb98305ffb293d44b120094e0a60877c67791359"
        },
        "created_at": "2026-12-16T06:23:32.304350+00:00",
        "preparation_id": "ccf2b097-46ee-4722-bf82-3056bf1d6776"
      },
      {
        "digest": "c2c7d3a1813238107da7e2db67f0c0584d046b7c171867b4f4f2b8a38b5aa6e8",
        "content": {
          "runner": "python-unittest-v1",
          "runners": {
            "1e178b5c-5da3-4604-b23a-dbe436422a76": "python_unittest"
          },
          "artifacts": [
            {
              "path": "tests/sdd/43a93393-443b-4756-a5f2-4108550345fc/9/test_1e178b5c5da34604b23adbe436422a76.py",
              "sha256": "ba0dc2093919ff6ebd123cb3ffb3de3a8f8dcf8ee7d183b863a05d1f7114d284",
              "test_revision_id": "1e178b5c-5da3-4604-b23a-dbe436422a76"
            }
          ],
          "generation": 9,
          "catalog_digest": "51ef28e3504a8b681664a120d35b592ce52aa84a22ab961b7da8e51356ca857b",
          "preparation_id": "cfdc5c08-59e4-4d9a-acf5-b391a93a5867",
          "initial_results": [
            {
              "origin": "host_script",
              "outcome": "passed",
              "tests_run": 4,
              "receipt_id": "966ee582-f982-4da0-b90f-aaedbe67ecfc",
              "stderr_sha256": "386cca66edb125efc2f013721dd079b62289c5dcea4b3543ed97014d8e1b6aa2",
              "stdout_sha256": "1a0a8c01e304ca012e9489f88b465262ad42720bb6d5b2217844908f09d1f661",
              "classification": "existing_behavior",
              "test_revision_id": "1e178b5c-5da3-4604-b23a-dbe436422a76",
              "workspace_snapshot_sha256": "a20b9c075ed231f83672eb588f4ee7742eb10525a1275b295e77521dfbd1c9d9"
            }
          ],
          "author_session_id": "346c2f1b-3afc-410d-a6e6-edf9b1436d93",
          "configuration_digest": "502aca3259c10866e3bd998e0ac4f046dddbde2e50d1f8eebdb21a53afc156a1"
        },
        "created_at": "2026-12-16T16:54:51.677464+00:00",
        "preparation_id": "cfdc5c08-59e4-4d9a-acf5-b391a93a5867"
      },
      {
        "digest": "33e6bfb68ae60bdf840f0347b9bde68c62fe366e3bcb6e02e0a52fcc6f15a359",
        "content": {
          "runner": "python-unittest-v1",
          "runners": {
            "c060a7b2-c802-4c16-b545-84b8a8f443a9": "python_unittest"
          },
          "artifacts": [
            {
              "path": "tests/sdd/07f07ff5-dd07-48e4-8e31-1a18d1fae1bd/7/test_c060a7b2c8024c16b54584b8a8f443a9.py",
              "sha256": "209f10473661fbb9db1e10608fab952b14fb6b0d5fe46bbfe6ae203524826951",
              "test_revision_id": "c060a7b2-c802-4c16-b545-84b8a8f443a9"
            }
          ],
          "generation": 7,
          "catalog_digest": "e869a9162cb7c3e27e79e98647f2ad0a5380e3f450c88e8be60ac0d43d22a296",
          "preparation_id": "d59495f3-8082-4d80-9939-a7a1ea186270",
          "initial_results": [
            {
              "origin": "host_script",
              "outcome": "passed",
              "tests_run": 5,
              "receipt_id": "44d89a9c-c17d-4861-85a0-ff82e0a392b6",
              "stderr_sha256": "2f02e1c9209fbe6b4ef155285562533aeb21963b73101eb27d300f2bdc6b1471",
              "stdout_sha256": "7ad9dcb704e60354b86251692ff15fbac95fa6f2ac3f958ec0b961719e560c16",
              "classification": "existing_behavior",
              "test_revision_id": "c060a7b2-c802-4c16-b545-84b8a8f443a9",
              "workspace_snapshot_sha256": "9c7bc4ce7d52cb1607e62979b44d91f820d19d7bf619480eec1a053c2e5e8167"
            }
          ],
          "author_session_id": "80204fa2-0ae9-4425-a7c1-7139bb91165c",
          "configuration_digest": "502aca3259c10866e3bd998e0ac4f046dddbde2e50d1f8eebdb21a53afc156a1"
        },
        "created_at": "2026-12-16T16:54:12.795148+00:00",
        "preparation_id": "d59495f3-8082-4d80-9939-a7a1ea186270"
      },
      {
        "digest": "c6111292c8e49735ab5339819c079f0de7022c5547b915ee23dabb514da38685",
        "content": {
          "runner": "python-unittest-v1",
          "runners": {
            "183a2c3e-134b-4e45-ab1c-08a1ec6e289d": "python_unittest"
          },
          "artifacts": [
            {
              "path": "tests/sdd/86cd481a-4d5e-4be7-9dfd-5fa298eaaaa2/5/test_183a2c3e134b4e45ab1c08a1ec6e289d.py",
              "sha256": "504797216027c72b12ecb9cf6f65bb9750e41e6214f20d10bcf2ca228eed8c6f",
              "test_revision_id": "183a2c3e-134b-4e45-ab1c-08a1ec6e289d"
            }
          ],
          "generation": 5,
          "catalog_digest": "b3cefe75a15a7c8455d6f8f39ff0e9bbfb011111094807b779b0cab59a2908bd",
          "preparation_id": "d776d268-ed08-4ca1-a7d4-313f68478ac6",
          "initial_results": [
            {
              "origin": "host_script",
              "outcome": "failed",
              "tests_run": 3,
              "receipt_id": "14631353-8d33-4fba-9c42-b8828365cb34",
              "stderr_sha256": "a8ad0a45a56ee91ca4571db77ecfd5c06ec78ae09a5e835b2b0374b9bfa92b79",
              "stdout_sha256": "c16b4600dc2cd8ae38adbf5598fba4a0bb8dcbdb640efff84f39e1e2efab78a4",
              "classification": "functional",
              "test_revision_id": "183a2c3e-134b-4e45-ab1c-08a1ec6e289d",
              "workspace_snapshot_sha256": "d297cbf4ce8716cc4f46705653e2fe86ab9c97597ad5318de9a25734ee603e51"
            }
          ],
          "author_session_id": "573b0e83-ea1b-4fdd-9715-4950b2b5ab48",
          "configuration_digest": "88e758ad4b04f0e7fc3ab8064d7de7a806bee0ba66d34673989d1648a24706dd"
        },
        "created_at": "2026-12-16T07:38:51.843399+00:00",
        "preparation_id": "d776d268-ed08-4ca1-a7d4-313f68478ac6"
      },
      {
        "digest": "d4cf047432cbb4d63526ccd0a1eab0246fe640f55fabab0d27220c703bffcbb1",
        "content": {
          "runner": "python-unittest-v1",
          "runners": {
            "183a2c3e-134b-4e45-ab1c-08a1ec6e289d": "python_unittest"
          },
          "artifacts": [
            {
              "path": "tests/sdd/86cd481a-4d5e-4be7-9dfd-5fa298eaaaa2/3/test_183a2c3e134b4e45ab1c08a1ec6e289d.py",
              "sha256": "b8e3b9d314d21e3b531573a08ec99e12fe19f03777c6e688c9bf4203689dee88",
              "test_revision_id": "183a2c3e-134b-4e45-ab1c-08a1ec6e289d"
            }
          ],
          "generation": 3,
          "catalog_digest": "b3cefe75a15a7c8455d6f8f39ff0e9bbfb011111094807b779b0cab59a2908bd",
          "preparation_id": "db0fc020-6ed9-4d99-b22b-230cf160f086",
          "initial_results": [
            {
              "origin": "host_script",
              "outcome": "failed",
              "tests_run": 6,
              "receipt_id": "1fc0d12d-2452-4d6e-a718-34de0111e3ca",
              "stderr_sha256": "8313b817da117ea476eb687269bcdd03de05b0b619c1d63129941022cd45df08",
              "stdout_sha256": "6359154d5e165d1179ba383ba87afb5c3705d3779673f755d76f8e59fe813943",
              "classification": "functional",
              "test_revision_id": "183a2c3e-134b-4e45-ab1c-08a1ec6e289d",
              "workspace_snapshot_sha256": "3aed434cbf03427fae3ed3ce10982f40891e2a4f03b4151fd295e8796b2e6e04"
            }
          ],
          "author_session_id": "eab8fc17-512c-4d80-af21-2e6bd006b117",
          "configuration_digest": "d3c275d4a98cfaf5d1342388e8d4cbb0d1b0ff1eafb3a9d7bab99183bdbb03c1"
        },
        "created_at": "2026-12-16T07:22:41.884115+00:00",
        "preparation_id": "db0fc020-6ed9-4d99-b22b-230cf160f086"
      },
      {
        "digest": "ffd45f08e654768f217a872f141a4d9c6cffcbc65df2a8b94d0ee84fef3eac19",
        "content": {
          "runner": "python-unittest-v1",
          "runners": {
            "183a2c3e-134b-4e45-ab1c-08a1ec6e289d": "python_unittest"
          },
          "artifacts": [
            {
              "path": "tests/sdd/86cd481a-4d5e-4be7-9dfd-5fa298eaaaa2/7/test_183a2c3e134b4e45ab1c08a1ec6e289d.py",
              "sha256": "504797216027c72b12ecb9cf6f65bb9750e41e6214f20d10bcf2ca228eed8c6f",
              "test_revision_id": "183a2c3e-134b-4e45-ab1c-08a1ec6e289d"
            }
          ],
          "generation": 7,
          "catalog_digest": "b3cefe75a15a7c8455d6f8f39ff0e9bbfb011111094807b779b0cab59a2908bd",
          "preparation_id": "ef42bad1-665f-48b7-9ce3-8104da750b66",
          "initial_results": [
            {
              "origin": "host_script",
              "outcome": "passed",
              "tests_run": 3,
              "receipt_id": "f091e83c-9a7e-4fcb-bab4-21f099611662",
              "stderr_sha256": "7549c8d04ae593ce606c5f79a6b205e509466decf5b8df1c2cef5c3a094c1bce",
              "stdout_sha256": "20eb29689f91f7766e7dbeae06664b1b86dcdb0d1320612165cdc12855c44e82",
              "classification": "existing_behavior",
              "test_revision_id": "183a2c3e-134b-4e45-ab1c-08a1ec6e289d",
              "workspace_snapshot_sha256": "4702c3264fafefa4ae43166b71c1a3159486c37264c6734574e0c6c9a65229dc"
            }
          ],
          "author_session_id": "573b0e83-ea1b-4fdd-9715-4950b2b5ab48",
          "configuration_digest": "940ab337126c6e092fee42ce2f6ca1db109b92893aa78b0b9680ba62480445f9"
        },
        "created_at": "2026-12-16T16:48:39.070598+00:00",
        "preparation_id": "ef42bad1-665f-48b7-9ce3-8104da750b66"
      },
      {
        "digest": "36ec2dc167ba7ced3079e5fb09751dc284e02db27b271a5300cb6117acae1867",
        "content": {
          "runner": "python-unittest-v1",
          "runners": {
            "122fb953-e1ec-40ce-863f-b749a0917092": "python_unittest"
          },
          "artifacts": [
            {
              "path": "tests/sdd/de56ce7a-a71c-4aed-ac55-8675b67ef138/3/test_122fb953e1ec40ce863fb749a0917092.py",
              "sha256": "48a559d22a6f3579f0a9568f909e0af75a8b7c90c8fafe61adf3757986b38731",
              "test_revision_id": "122fb953-e1ec-40ce-863f-b749a0917092"
            }
          ],
          "generation": 3,
          "catalog_digest": "9472c0ccc42c1b90fa7d7f3ef212bb99d98b160894ba51d80d4e3657d4d6e8d8",
          "preparation_id": "f6747a84-c7e2-4b67-ae6e-edd116e6e230",
          "initial_results": [
            {
              "origin": "host_script",
              "outcome": "failed",
              "tests_run": 4,
              "receipt_id": "16459998-6827-46ad-bfad-4aed4c23009e",
              "stderr_sha256": "b350c6b4dd7c57485bc5c1b9cf20d4427abfd8b531ccd5f2352b161792ab337d",
              "stdout_sha256": "56ef1259eec6f64c2b924083f688143cb88def9ca2a6246a0475e8e6e332896a",
              "classification": "functional",
              "test_revision_id": "122fb953-e1ec-40ce-863f-b749a0917092",
              "workspace_snapshot_sha256": "2c9174cf621e251587931a26cd1f4f829872acf52136090f16acbdb2f3e26891"
            }
          ],
          "author_session_id": "a35541b9-160d-4ffe-acba-e51c1fe837c1",
          "configuration_digest": "d3c275d4a98cfaf5d1342388e8d4cbb0d1b0ff1eafb3a9d7bab99183bdbb03c1"
        },
        "created_at": "2026-12-16T07:24:10.283002+00:00",
        "preparation_id": "f6747a84-c7e2-4b67-ae6e-edd116e6e230"
      },
      {
        "digest": "da74f3958bd0eda64cbf321c81961ce95f5e46cebe6f3c2a7e05463e6019c4bf",
        "content": {
          "runner": "python-unittest-v1",
          "runners": {
            "1e178b5c-5da3-4604-b23a-dbe436422a76": "python_unittest"
          },
          "artifacts": [
            {
              "path": "tests/sdd/43a93393-443b-4756-a5f2-4108550345fc/8/test_1e178b5c5da34604b23adbe436422a76.py",
              "sha256": "ba0dc2093919ff6ebd123cb3ffb3de3a8f8dcf8ee7d183b863a05d1f7114d284",
              "test_revision_id": "1e178b5c-5da3-4604-b23a-dbe436422a76"
            }
          ],
          "generation": 8,
          "catalog_digest": "51ef28e3504a8b681664a120d35b592ce52aa84a22ab961b7da8e51356ca857b",
          "preparation_id": "fc88ed01-f85b-477a-8afa-6ddc33b9a379",
          "initial_results": [
            {
              "origin": "host_script",
              "outcome": "passed",
              "tests_run": 4,
              "receipt_id": "f55d2d1f-a2e8-4521-8f98-2bb07d17dc92",
              "stderr_sha256": "dce7842290d08d4717601002b869b09e58b70d230c10252f55f51e275afe4da9",
              "stdout_sha256": "1a0a8c01e304ca012e9489f88b465262ad42720bb6d5b2217844908f09d1f661",
              "classification": "existing_behavior",
              "test_revision_id": "1e178b5c-5da3-4604-b23a-dbe436422a76",
              "workspace_snapshot_sha256": "81ef5ad0b730fa544cf317f61de8ff9d09fb4689929ab035c0b7aa81c49e0f34"
            }
          ],
          "author_session_id": "346c2f1b-3afc-410d-a6e6-edf9b1436d93",
          "configuration_digest": "fd5fc6c240fceef9da1346afd9255c04de8f642d1feba672f5c351e26a4efc26"
        },
        "created_at": "2026-12-16T16:43:29.099442+00:00",
        "preparation_id": "fc88ed01-f85b-477a-8afa-6ddc33b9a379"
      }
    ]
  },
  "report_id": "b8fbbcc6-fb0a-456d-8936-5c5c54344cff",
  "workspace": "/home/pedro/proyectos visual studio code/plugin_sdd",
  "configuration_digest": "502aca3259c10866e3bd998e0ac4f046dddbde2e50d1f8eebdb21a53afc156a1",
  "requirement_approval_id": "3f00ffe0-1643-4730-9ca0-139b20056c32",
  "workspace_snapshot_paths": [
    "gui_smoke_20261201",
    "plugin_sdd_v02-main/src/extension.ts",
    "plugin_sdd_v02-main/src/mcp/requirementsMcpClient.ts",
    "plugin_sdd_v02-main/src/mcp/sddFlowInventoryClient.ts",
    "plugin_sdd_v02-main/src/mcp/sddFlowInventoryContract.ts",
    "plugin_sdd_v02-main/src/ui/cascadeGeneration.ts",
    "plugin_sdd_v02-main/src/ui/markdownRenderer.ts",
    "plugin_sdd_v02-main/src/ui/requirementsCanvas.ts",
    "plugin_sdd_v02-main/src/ui/requirementsTelemetry.ts",
    "plugin_sdd_v02-main/src/ui/sddRequirementsView.ts",
    "tests/sdd/07f07ff5-dd07-48e4-8e31-1a18d1fae1bd/7",
    "tests/sdd/43a93393-443b-4756-a5f2-4108550345fc/9",
    "tests/sdd/86cd481a-4d5e-4be7-9dfd-5fa298eaaaa2/8",
    "tests/sdd/de56ce7a-a71c-4aed-ac55-8675b67ef138/8"
  ],
  "workspace_snapshot_sha256": "7114136c69be7ee76a582fb3be11d4a91c7d7ac37e9d9741588f6d10f59cdbcf"
}
```
## Hallazgos
## Evidencias
Huella SHA-256 del contenido mostrado: c28e790f2928e379685be02fbe49ab7dd1cf976034a8ccb2d3d4cd00daa28b34