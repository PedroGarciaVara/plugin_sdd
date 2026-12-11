export class HostLifecycleFence {
  private generation = 0;
  private active = false;

  public capture(): number {
    return this.generation;
  }

  public beginExplicitRestart(): number {
    this.generation += 1;
    this.active = true;
    return this.generation;
  }

  public disable(): number {
    this.generation += 1;
    this.active = false;
    return this.generation;
  }

  public invalidate(): number {
    this.generation += 1;
    this.active = false;
    return this.generation;
  }

  public isCurrent(generation: number): boolean {
    return this.active && generation === this.generation;
  }

  public isGeneration(generation: number): boolean {
    return generation === this.generation;
  }

  public isActive(): boolean {
    return this.active;
  }
}
