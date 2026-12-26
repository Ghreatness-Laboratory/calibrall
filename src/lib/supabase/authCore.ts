export function countSupabaseAuthCookies(
  cookies: Array<{ name: string; value?: string }> | null | undefined
): number {
  if (!Array.isArray(cookies)) return 0;
  return cookies.filter((c) => /^sb-.*-auth-token/.test(c.name)).length;
}
