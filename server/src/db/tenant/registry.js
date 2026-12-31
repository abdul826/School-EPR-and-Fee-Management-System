const registry = new Map();

/**
 * Registers a schema that belongs to every school database.
 * Tenant models must never be created on the global mongoose instance.
 */
export function registerTenantModel(name, schema) {
  if (registry.has(name) && registry.get(name) !== schema) {
    throw new Error(`Tenant model "${name}" is already registered with a different schema`);
  }
  registry.set(name, schema);
}

export function tenantModelNames() {
  return [...registry.keys()];
}

/** Compiles all registered tenant models on one school's DB handle. */
export function buildTenantModels(db) {
  const models = {};
  for (const [name, schema] of registry) {
    models[name] = db.models[name] ?? db.model(name, schema);
  }
  return Object.freeze(models);
}
