export const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });

/** Caller context from query params: ?actor=name&surface=cowork */
export function contextFrom(url: URL) {
  const clean = (v: string | null) => (v ? v.slice(0, 100) : undefined);
  return { actor: clean(url.searchParams.get('actor')), surface: clean(url.searchParams.get('surface')) };
}
