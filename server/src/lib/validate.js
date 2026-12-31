import { Errors } from './errors.js';

/** Parses `input` with a Zod schema or throws `400 VALIDATION_ERROR` with field details. */
export function parseWith(schema, input) {
  const parsed = schema.safeParse(input ?? {});
  if (!parsed.success) {
    throw Errors.validation(parsed.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message })));
  }
  return parsed.data;
}

export const OBJECT_ID_PATTERN = /^[a-f0-9]{24}$/;
