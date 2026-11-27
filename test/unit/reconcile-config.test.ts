import { describe, it, expect } from 'vitest';
import { config } from '../../functions/reconcile';

// The platform's condition evaluator supports $eq $ne $lt $lte $gt $gte $in
// $exists $empty $objectid $or $and $regex; anything else never matches.
const SUPPORTED = new Set(['$eq', '$ne', '$lt', '$lte', '$gt', '$gte', '$in', '$exists', '$empty', '$objectid', '$or', '$and', '$regex', '$settings']);
const operators = (value: unknown): string[] =>
  value && typeof value === 'object'
    ? Object.entries(value).flatMap(([key, inner]) => [...(key.startsWith('$') ? [key] : []), ...operators(inner)])
    : [];

describe('reconcile cron', () => {
  it('runs hourly, only once the API key is filled in', () => {
    expect(config.cron).toEqual({
      schedule: '12 * * * *',
      conditions: { $settings: { connection: { api_key: { $empty: false } } } },
    });
    expect(operators((config.cron as SwellData).conditions).every((op) => SUPPORTED.has(op))).toBe(true);
  });
});
