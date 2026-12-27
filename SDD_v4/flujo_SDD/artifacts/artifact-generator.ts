export function generateSpecification(requirementText: string): string {
  const calculator = requirementText.toLowerCase().includes("calculadora");
  if (calculator) {
    return `# Specification — Calculadora científica local

## Objetivo
Como usuario local, quiero una calculadora científica autónoma para realizar operaciones básicas y científicas sin servicios externos.

## Requisitos funcionales
- FR-01: sumar, restar, multiplicar y dividir dos operandos.
- FR-02: calcular potencia, raíz cuadrada, seno y coseno.
- FR-03: mostrar el resultado en pantalla y un mensaje seguro para entradas inválidas.
- FR-04: bloquear explícitamente la división por cero y la raíz de números negativos.

## Criterios de aceptación
- CUANDO se introducen dos operandos válidos, EL SISTEMA DEBERÁ devolver la operación seleccionada.
- CUANDO el usuario solicita una operación científica válida, EL SISTEMA DEBERÁ devolver un número finito.
- CUANDO el input es inválido o genera división por cero, EL SISTEMA DEBERÁ mostrar un error controlado.

## Restricciones
- Operación local sin red, autenticación ni servicios cloud.
- Las pruebas ejecutan contratos reales del módulo de cálculo.

## Origen
Solicitud humana: ${JSON.stringify(requirementText)}
`;
  }
  return `# Specification — Requerimiento local

## Objetivo
${requirementText}

## Criterios de aceptación
- CUANDO se ejecuta la implementación, EL SISTEMA DEBERÁ conservar el cambio dentro del worktree.
- CUANDO finalizan los checks, EL SISTEMA DEBERÁ bloquear el commit si no superan las verificaciones.
`;
}

export function generateTaskPlan(specification: string): string {
  const tasks = specification.includes("Calculadora")
    ? [
        "Crear el módulo puro de operaciones básicas y científicas.",
        "Construir la interfaz local con entrada, operación y resultado.",
        "Añadir tests de operaciones válidas y errores de dominio.",
        "Ejecutar verificación determinista en el worktree.",
        "Solicitar aprobación humana antes del commit.",
      ]
    : [
        "Implementar el alcance validado dentro del worktree.",
        "Añadir una prueba verificable del cambio.",
        "Ejecutar checks del host y solicitar aprobación humana.",
      ];
  return `# Plan de tareas\n\n${tasks.map((task, index) => `${index + 1}. ${task}`).join("\n")}\n`;
}
