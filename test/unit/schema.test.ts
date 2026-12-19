import { describe, expect, it } from 'vitest';
import * as z from 'zod/v4';
import { portable, splitTypeArrays } from '../../src/schema.js';

describe('splitTypeArrays', () => {
  it('turns type arrays into anyOf branches and keeps other keywords', () => {
    expect(
      splitTypeArrays({
        type: 'object',
        properties: {
          price: { type: ['number', 'null'], description: 'Price' },
          type: { type: 'string' },
          tags: { type: 'array', items: { type: ['string', 'null'] } },
        },
        required: ['price', 'type'],
      }),
    ).toEqual({
      type: 'object',
      properties: {
        price: { anyOf: [{ type: 'number' }, { type: 'null' }], description: 'Price' },
        type: { type: 'string' },
        tags: { type: 'array', items: { anyOf: [{ type: 'string' }, { type: 'null' }] } },
      },
      required: ['price', 'type'],
    });
  });
});

describe('portable', () => {
  const schema = z.object({ price: z.number().nullable() });

  it('changes the published JSON Schema only', () => {
    const wrapped = portable(schema);
    const json = wrapped['~standard'].jsonSchema.output({ target: 'draft-2020-12' });
    expect(json.properties).toEqual({ price: { anyOf: [{ type: 'number' }, { type: 'null' }] } });
    expect(wrapped.safeParse({ price: null }).success).toBe(true);
    expect(wrapped.safeParse({ price: 'x' }).success).toBe(false);
  });
});
