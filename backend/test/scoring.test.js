import { test, expect } from 'vitest';
import { points, isGrounded } from '../src/utils/scoring.js';

test('10 for the right bucket, 3 for the next one', () => {
  expect(points('0-5', 5)).toBe(10);
  expect(points('6-10', 11)).toBe(3);
  expect(points('0-5', 14)).toBe(0);
});
test('rejects invented numbers', () => {
  expect(isGrounded('He made 42.', '{"runs":42}')).toBe(true);
  expect(isGrounded('He made 57.', '{"runs":42}')).toBe(false);
});
