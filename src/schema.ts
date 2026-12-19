/**
 * Makes tool schemas portable across MCP clients.
 *
 * zod writes a nullable field as `"type": ["number", "null"]`. That is valid JSON Schema, but clients
 * that map tool schemas onto a single-`type` dialect (for example Gemini-style function declarations)
 * reject or mangle it. This rewrites every such type array into `anyOf` branches with one type each,
 * which every client understands. Validation is unchanged: only the published JSON Schema differs.
 */

type Json = Record<string, unknown>;

/** Returns a copy of a JSON Schema with every `type: [...]` split into `anyOf` branches. */
export function splitTypeArrays(node: unknown): unknown {
  if (Array.isArray(node)) return node.map(splitTypeArrays);
  if (node === null || typeof node !== 'object') return node;

  const out: Json = {};
  for (const [key, value] of Object.entries(node as Json)) {
    // `properties`, `$defs` and similar hold maps of schemas: their keys are names, not keywords.
    out[key] = splitTypeArrays(value);
  }
  if (!Array.isArray(out.type)) return out;

  const { type, ...rest } = out;
  const types = type as string[];
  if (types.length === 1) return { ...rest, type: types[0] };
  // Keywords such as `description` stay on the outer schema; the branches only carry the type.
  return { ...rest, anyOf: types.map((t) => ({ type: t })) };
}

interface StandardJsonSchema {
  jsonSchema?: {
    input: (options: { target: string }) => Json;
    output: (options: { target: string }) => Json;
  };
}

/**
 * Wraps a zod (Standard Schema) object so that the JSON Schema the MCP SDK publishes for it is
 * portable. Everything else, including validation and TypeScript types, is the original schema's.
 */
export function portable<T extends object>(schema: T): T {
  const standard = (schema as { '~standard': StandardJsonSchema })['~standard'];
  const jsonSchema = standard.jsonSchema;
  if (!jsonSchema) return schema;

  const wrapped = {
    ...standard,
    jsonSchema: {
      input: (options: { target: string }) => splitTypeArrays(jsonSchema.input(options)) as Json,
      output: (options: { target: string }) => splitTypeArrays(jsonSchema.output(options)) as Json,
    },
  };
  return new Proxy(schema, {
    get: (target, property, receiver) =>
      property === '~standard' ? wrapped : Reflect.get(target, property, receiver),
  });
}
