export const BUCKETS = ['0-5', '6-10', '11+'];
export const bucketOf = (runs) => (runs <= 5 ? '0-5' : runs <= 10 ? '6-10' : '11+');
// 10 for the right bucket, 3 for a neighbouring one
export function points(predicted, runs) {
  const gap = Math.abs(BUCKETS.indexOf(predicted) - BUCKETS.indexOf(bucketOf(runs)));
  return gap === 0 ? 10 : gap === 1 ? 3 : 0;
}
// every number in an AI answer must appear in the data it was given
export function isGrounded(answer, context) {
  const nums = (s) => s.match(/\d+(\.\d+)?/g) || [];
  const known = new Set(nums(context));
  return nums(answer).every((n) => known.has(n));
}
