/**
 * A queue of one: each job starts when the previous one settles. The model's database readers
 * go through it, because the runner refuses (rather than queues) past five runs per pool and a
 * model happily asks for several tables at once.
 */
export function serial(): <T>(job: () => Promise<T>) => Promise<T> {
  let tail: Promise<unknown> = Promise.resolve()
  return <T>(job: () => Promise<T>): Promise<T> => {
    const next = tail.then(job, job)
    tail = next.catch(() => undefined)
    return next
  }
}
