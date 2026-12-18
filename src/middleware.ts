import { NextResponse, type NextRequest } from 'next/server';
import { isPublicPagePath } from '@/lib/auth/routeAccess';
import { getMiddlewareAuthSession, hasAuthCookieInList } from '@/lib/supabase/authCore';

export async function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;

  if (
    pathname.startsWith('/api/') ||
    isPublicPagePath(pathname) ||
    !hasAuthCookieInList(request.cookies.getAll())
  ) {
    return NextResponse.next();
  }

  const holder = { response: NextResponse.next({ request }) };
  await getMiddlewareAuthSession(request, holder);
  return holder.response;
}

export const config = {
  matcher: [
    '/((?!_next/static|_next/image|favicon\\.ico|favicon-32x32\\.png|apple-touch-icon\\.png|sw\\.js|manifest\\.webmanifest|robots\\.txt|sitemap\\.xml|icons/|crests/|assets/|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico|css|js|woff|woff2|map)$).*)',
  ],
};
