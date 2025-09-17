import { createClient } from '@supabase/supabase-js';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const SUPABASE_URL = process.env.SUPABASE_URL!;
const SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY!;
const PROXY_TOKEN = process.env.PROXY_TOKEN || '';

function withCors(req: Request, headers = new Headers()) {
  const allowed = (process.env.CORS_ORIGIN || '*')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  const origin = req.headers.get('origin') || '';
  const allow = allowed.includes('*') ? '*' : (allowed.includes(origin) ? origin : 'null');
  headers.set('Access-Control-Allow-Origin', allow);
  headers.set('Access-Control-Allow-Methods', 'GET, OPTIONS');
  headers.set('Access-Control-Allow-Headers', 'Content-Type, X-Proxy-Key');
  headers.set('Vary', 'Origin');
  return headers;
}

export async function OPTIONS(req: Request) {
  return new Response(null, { status: 204, headers: withCors(req) });
}

export async function GET(req: Request) {
  const headers = withCors(req, new Headers());
  headers.set('Cache-Control', 's-maxage=60');

  if (!SUPABASE_URL || !SERVICE_ROLE_KEY) {
    return new Response(JSON.stringify({ error: 'Server not configured' }), { status: 500, headers });
  }

  if (PROXY_TOKEN) {
    const key = req.headers.get('x-proxy-key');
    if (!key || key !== PROXY_TOKEN) {
      return new Response(JSON.stringify({ error: 'Unauthorized' }), { status: 401, headers });
    }
  }

  try {
    const supabase = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, { auth: { persistSession: false } });

    // Count of published + active buildings
    const countQuery = supabase
      .from('buildings')
      .select('id', { count: 'exact', head: true })
      .eq('is_active', true)
      .eq('status', 'published');

    const { count, error: countError } = await countQuery;
    if (countError) {
      return new Response(JSON.stringify({ error: countError.message }), { status: 500, headers });
    }

    // Last updated timestamp among published + active
    const { data: latest, error: latestErr } = await supabase
      .from('buildings')
      .select('updated_at, created_at')
      .eq('is_active', true)
      .eq('status', 'published')
      .order('updated_at', { ascending: false, nullsFirst: false })
      .limit(1);

    if (latestErr) {
      return new Response(JSON.stringify({ error: latestErr.message }), { status: 500, headers });
    }

    const lastUpdated = latest && latest.length > 0
      ? (latest[0].updated_at || latest[0].created_at)
      : null;

    return new Response(
      JSON.stringify({ ok: true, count: count ?? 0, lastUpdated }),
      { status: 200, headers }
    );
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Unexpected error';
    return new Response(JSON.stringify({ error: message }), { status: 500, headers });
  }
}

