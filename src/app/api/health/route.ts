export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

function withCors(req: Request, headers = new Headers()) {
  const allowed = (process.env.CORS_ORIGIN || '*')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  const origin = req.headers.get('origin') || '';
  const allow = allowed.includes('*') ? '*' : (allowed.includes(origin) ? origin : 'null');
  headers.set('Access-Control-Allow-Origin', allow);
  headers.set('Access-Control-Allow-Methods', 'GET, OPTIONS');
  headers.set('Access-Control-Allow-Headers', 'Content-Type');
  headers.set('Vary', 'Origin');
  return headers;
}

export async function OPTIONS(req: Request) {
  return new Response(null, { status: 204, headers: withCors(req) });
}

export async function GET(req: Request) {
  const headers = withCors(req, new Headers());
  headers.set('Cache-Control', 's-maxage=30');

  const now = new Date().toISOString();
  const configured = Boolean(process.env.SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY);

  return new Response(
    JSON.stringify({ ok: true, time: now, configured }),
    { status: 200, headers }
  );
}

