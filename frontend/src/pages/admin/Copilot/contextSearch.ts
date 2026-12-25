export function contextQuery(value: string) {
  return value.trim().replace(/^#/, '').trim().toLowerCase();
}

// Admin list endpoints have no code filter. Only load the full tab during search.
export async function contextPage<T>(
  load: (params: { page: number; size: number }) => Promise<{ content: T[]; totalPages: number }>,
  page: number, searching: boolean, active: () => boolean,
) {
  const size = searching ? 100 : 8;
  const first = await load({ page, size });
  const content = [...first.content];
  for (let next = page + 1; searching && active() && next < first.totalPages; next++) {
    const result = await load({ page: next, size });
    content.push(...result.content);
  }
  return { content, totalPages: first.totalPages };
}
