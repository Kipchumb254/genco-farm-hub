export function backoff(attempts: number, random = Math.random) {
  return Math.round(
    Math.min(60_000, 1000 * 2 ** Math.min(attempts, 6)) *
      (0.5 + 0.5 * random()),
  );
}
