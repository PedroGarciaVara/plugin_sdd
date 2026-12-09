export function shouldApplyCascadeResponse(generation: number, currentGeneration: number): boolean {
  return generation === currentGeneration;
}