export function countSupabaseAuthCookies(
  cookies: Array<{ name: string; value?: string }>
): number {
  if (!Array.isArray(cookies)) return 0;
  return cookies.filter((c) => /^sb-.+-auth-token(\.\d+)?$/.test(c.name)).length;
}
