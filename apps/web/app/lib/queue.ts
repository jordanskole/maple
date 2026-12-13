/** Runs jobs one at a time, in the order they were asked for. One that fails doesn't hold up the next. */
export function createQueue(): <T>(job: () => Promise<T>) => Promise<T> {
  let last: Promise<void> = Promise.resolve();
  return (job) => {
    const result = last.then(job);
    last = result.then(
      () => {},
      () => {},
    );
    return result;
  };
}
