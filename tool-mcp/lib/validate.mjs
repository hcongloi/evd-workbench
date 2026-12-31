/* Minimal JSON Schema (strict subset) validator for MCP tool inputs.
   Supports: type, properties, required, additionalProperties, enum, const,
   pattern, minLength/maxLength, minimum/maximum, items, minItems/maxItems. */

function typeOf(value) {
  if (value === null) return 'null';
  if (Array.isArray(value)) return 'array';
  if (Number.isInteger(value)) return 'integer';
  return typeof value;
}

function typeMatches(expected, value) {
  const actual = typeOf(value);
  if (expected === 'number') return actual === 'number' || actual === 'integer';
  return actual === expected;
}

function hintOf(schema) {
  return schema?.['x-hint'] || schema?.description || '';
}

export function validateSchema(schema, value, path = '$') {
  const errors = [];
  if (!schema || typeof schema !== 'object') return errors;
  const push = (keyword, message, extra = {}) => errors.push({ path, keyword, message, hint: hintOf(schema), ...extra });

  if (schema.const !== undefined && JSON.stringify(value) !== JSON.stringify(schema.const)) {
    push('const', `must equal ${JSON.stringify(schema.const)} (got ${JSON.stringify(value)})`);
    return errors;
  }
  if (schema.enum && !schema.enum.includes(value)) {
    push('enum', `must be one of ${schema.enum.join(', ')} (got ${JSON.stringify(value)})`);
    return errors;
  }
  if (schema.type) {
    const allowed = Array.isArray(schema.type) ? schema.type : [schema.type];
    if (!allowed.some((t) => typeMatches(t, value))) {
      push('type', `must be of type ${allowed.join(' | ')} (got ${typeOf(value)})`);
      return errors;
    }
  }
  if (typeof value === 'string') {
    if (schema.minLength !== undefined && value.length < schema.minLength) {
      push('minLength', `must have at least ${schema.minLength} characters (got ${value.length})`);
    }
    if (schema.maxLength !== undefined && value.length > schema.maxLength) {
      push('maxLength', `must have at most ${schema.maxLength} characters (got ${value.length})`);
    }
    if (schema.pattern) {
      let re;
      try {
        re = new RegExp(schema.pattern);
      } catch {
        re = null;
      }
      if (re && !re.test(value)) {
        push('pattern', `must match pattern ${schema.pattern} (got ${JSON.stringify(value)})`);
      }
    }
  }
  if (typeof value === 'number') {
    if (schema.minimum !== undefined && value < schema.minimum) push('minimum', `must be >= ${schema.minimum} (got ${value})`);
    if (schema.maximum !== undefined && value > schema.maximum) push('maximum', `must be <= ${schema.maximum} (got ${value})`);
  }
  if (Array.isArray(value)) {
    if (schema.minItems !== undefined && value.length < schema.minItems) push('minItems', `must have at least ${schema.minItems} items`);
    if (schema.maxItems !== undefined && value.length > schema.maxItems) push('maxItems', `must have at most ${schema.maxItems} items`);
    if (schema.items) value.forEach((item, i) => errors.push(...validateSchema(schema.items, item, `${path}[${i}]`)));
  }
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    const props = schema.properties || {};
    if (Array.isArray(schema.required)) {
      for (const key of schema.required) {
        if (!(key in value) || value[key] === undefined) {
          errors.push({
            path: `${path}.${key}`,
            keyword: 'required',
            message: `is required (missing)`,
            hint: hintOf(props[key]),
          });
        }
      }
    }
    if (schema.additionalProperties === false) {
      for (const key of Object.keys(value)) {
        if (!(key in props)) {
          errors.push({
            path: `${path}.${key}`,
            keyword: 'additionalProperties',
            message: `is not an allowed field (strict schema; additionalProperties=false)`,
            hint: `Allowed fields: ${Object.keys(props).join(', ') || '(none)'}.`,
          });
        }
      }
    }
    for (const [key, sub] of Object.entries(props)) {
      if (key in value && value[key] !== undefined) {
        errors.push(...validateSchema(sub, value[key], `${path}.${key}`));
      }
    }
  }
  return errors;
}

export function validateToolInput(tool, args) {
  const input = args && typeof args === 'object' ? args : {};
  const errors = validateSchema(tool.inputSchema, input, '$');
  if (errors.length === 0) return { ok: true, errors: [], message: '' };
  const lines = errors.map((e) => `- ${e.path}: ${e.message}${e.hint ? ` Hint: ${e.hint}` : ''}`);
  const message =
    `INVALID_ARGUMENTS: Tool "${tool.name}" rejected the input before execution.\n` +
    `${lines.join('\n')}\n` +
    `No side effects were applied. Fix these arguments and retry once with the corrected call.`;
  return { ok: false, errors, message };
}

export function formatErrors(errors) {
  return errors
    .map((e) => `${e.path}: ${e.message}${e.hint ? ` (${e.hint})` : ''}`)
    .join('; ');
}
