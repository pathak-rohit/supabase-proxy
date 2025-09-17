import { createClient } from '@supabase/supabase-js';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const SUPABASE_URL = process.env.SUPABASE_URL!;
const SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY!;
const PROXY_TOKEN = process.env.PROXY_TOKEN || '';
const CORS_ORIGIN = (process.env.CORS_ORIGIN || '*')
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean);

function allowOrigin(req: Request) {
  if (CORS_ORIGIN.includes('*')) return '*';
  const origin = req.headers.get('origin') || '';
  return CORS_ORIGIN.includes(origin) ? origin : 'null';
}

function withCors(req: Request, headers = new Headers()) {
  headers.set('Access-Control-Allow-Origin', allowOrigin(req));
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
  headers.set('Cache-Control', 's-maxage=60, stale-while-revalidate=60');

  if (!SUPABASE_URL || !SERVICE_ROLE_KEY) {
    return new Response(JSON.stringify({ error: 'Server not configured' }), {
      status: 500,
      headers,
    });
  }

  if (PROXY_TOKEN) {
    const key = req.headers.get('x-proxy-key');
    if (!key || key !== PROXY_TOKEN) {
      return new Response(JSON.stringify({ error: 'Unauthorized' }), {
        status: 401,
        headers,
      });
    }
  }

  const { searchParams } = new URL(req.url);
  const raw = (searchParams.get('search') || searchParams.get('q') || '').trim();
  const q = raw.replace(/[,]/g, ''); // avoid or() delimiter issues
  const limit = Math.max(
    1,
    Math.min(parseInt(searchParams.get('limit') || '10', 10) || 10, 50)
  );

  try {
    const supabase = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, {
      auth: { persistSession: false },
    });

    let query = supabase
      .from('buildings')
      .select(
        'id,name,address,latitude,longitude,total_residents,building_type,google_plus_code,status,is_active'
      )
      .eq('is_active', true)
      .eq('status', 'published')
      .order('name', { ascending: true })
      .limit(limit);

    if (q) {
      const like = `%${q}%`;
      query = query.or(
        `name.ilike.${like},address.ilike.${like},google_plus_code.ilike.${like}`
      );
    }

    const { data, error } = await query;
    if (error) {
      return new Response(JSON.stringify({ error: error.message }), {
        status: 500,
        headers,
      });
    }

    return new Response(JSON.stringify({ data: data || [] }), {
      status: 200,
      headers,
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Unexpected error';
    return new Response(JSON.stringify({ error: message }), {
      status: 500,
      headers,
    });
  }
}
