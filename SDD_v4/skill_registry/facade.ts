import type {
  Operation,
  SkillDocument,
  SkillDocumentDelivery,
  SkillRegistryBindings,
  SkillResolution,
  SkillResolver,
  SkillScope,
} from "./ports.js";

export class SkillRegistryFacade implements SkillResolver, SkillDocumentDelivery {
  readonly resolver: SkillResolver;
  readonly delivery: SkillDocumentDelivery;
  private readonly closeBinding: (() => void | Promise<void>) | undefined;

  constructor(bindings: SkillRegistryBindings) {
    this.resolver = bindings.resolver;
    this.delivery = bindings.delivery;
    this.closeBinding = bindings.close;
  }

  get mode(): NonNullable<SkillDocumentDelivery["mode"]> {
    return this.delivery.mode ?? "active";
  }

  resolve(scope: SkillScope, operation: Operation): Promise<SkillResolution | undefined> {
    return this.resolver.resolve(scope, operation);
  }

  read(decision: SkillResolution, scope: SkillScope): Promise<SkillDocument[]> {
    return this.delivery.read(decision, scope);
  }

  async close(): Promise<void> {
    await this.closeBinding?.();
  }
}

export function createSkillRegistryFacade(bindings: SkillRegistryBindings): SkillRegistryFacade {
  return new SkillRegistryFacade(bindings);
}
