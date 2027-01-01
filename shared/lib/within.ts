// A time limit on a load. A request on a stalled connection may never answer:
// without a limit its screen would wait for it for ever, and so would every
// reload that joins the one in flight (live.ts).

/** `work`, or a rejection ('timeout') once `ms` have passed without an answer. */
export function within<T>(ms: number, work: Promise<T>): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('timeout')), ms);
    work.then(resolve, reject).finally(() => clearTimeout(timer));
  });
}
