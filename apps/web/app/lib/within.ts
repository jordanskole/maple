/** What `asked` gives, or `otherwise` if it fails or takes longer than `ms`. Never rejects. */
export async function within<T>(ms: number, asked: Promise<T>, otherwise: T): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const limit = new Promise<T>((resolve) => {
    timer = setTimeout(() => resolve(otherwise), ms);
  });
  try {
    return await Promise.race([asked, limit]);
  } catch {
    return otherwise;
  } finally {
    clearTimeout(timer);
  }
}
