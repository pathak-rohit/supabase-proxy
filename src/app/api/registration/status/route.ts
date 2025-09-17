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
  headers.set('Cache-Control', 'no-store');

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
  const id = searchParams.get('id') || '';
  if (!id) {
    return new Response(JSON.stringify({ error: 'Missing id' }), {
      status: 400,
      headers,
    });
  }

  try {
    const supabase = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, {
      auth: { persistSession: false },
    });

    const { data, error } = await supabase
      .from('user_profiles')
      .select(
        `id,name,email,verification_status,verified_at,rejection_reason,buildings(id,name,address)`
      )
      .eq('id', id)
      .single();

    if (error) {
      return new Response(JSON.stringify({ error: error.message }), {
        status: 500,
        headers,
      });
    }

    if (!data) {
      return new Response(JSON.stringify({ error: 'Not found' }), {
        status: 404,
        headers,
      });
    }

    const payload = {
      id: data.id,
      name: data.name,
      email: data.email,
      status: data.verification_status,
      verifiedAt: data.verified_at,
      rejectionReason: data.rejection_reason,
      building: data.buildings,
    };

    return new Response(JSON.stringify({ success: true, data: payload }), {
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

