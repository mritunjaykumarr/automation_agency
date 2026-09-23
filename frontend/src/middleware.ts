import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';

export function middleware(request: NextRequest) {
  const sessionActive = request.cookies.get('sb-session-active')?.value === 'true';
  const { pathname } = request.nextUrl;

  // Prevent authenticated users from accessing login page
  if (sessionActive && pathname === '/login') {
    return NextResponse.redirect(new URL('/', request.url));
  }

  return NextResponse.next();
}

export const config = {
  matcher: ['/', '/login'],
};
