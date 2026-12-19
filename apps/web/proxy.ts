import { NextResponse, type NextRequest } from 'next/server';

/**
 * Optional viewer protection: with VIEWER_PASSWORD set, the page and
 * GET /api/tasks ask for HTTP Basic auth (any user name). The write side
 * (/mcp/<token>, /api/ingest) keeps its own token and is not affected.
 */
export function proxy(req: NextRequest) {
  const password = process.env.VIEWER_PASSWORD;
  if (!password) return NextResponse.next();
  const header = req.headers.get('authorization') ?? '';
  if (header.startsWith('Basic ')) {
    const decoded = atob(header.slice(6));
    if (decoded.slice(decoded.indexOf(':') + 1) === password) return NextResponse.next();
  }
  return new NextResponse('Authentication required', {
    status: 401,
    headers: { 'www-authenticate': 'Basic realm="agenttimeline", charset="UTF-8"' },
  });
}

export const config = {
  matcher: ['/((?!mcp/|api/ingest|_next/static|_next/image|favicon.ico).*)'],
};
