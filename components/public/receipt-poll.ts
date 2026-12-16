/** A receipt can be waiting or intentionally unbound. Never poll it forever. */
export function startReceiptChecks(refresh: () => void, pause: () => void) {
  let checks = 0;
  const timer = setInterval(() => {
    if (++checks === 30) {
      clearInterval(timer);
      pause();
    }
    refresh();
  }, 10_000);
  return () => clearInterval(timer);
}
