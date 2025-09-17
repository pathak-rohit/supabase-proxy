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
  headers.set('Access-Control-Allow-Methods', 'POST, OPTIONS');
  headers.set('Access-Control-Allow-Headers', 'Content-Type, X-Proxy-Key');
  headers.set('Vary', 'Origin');
  return headers;
}

export async function OPTIONS(req: Request) {
  return new Response(null, { status: 204, headers: withCors(req) });
}

export async function POST(req: Request) {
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

  try {
    const body = await req.json();
    const {
      email,
      phone,
      name,
      building_id,
      unit_number,
      floor_number,
      profile_photo,
      verification_documents,
      existing_auth_user_id,
    } = body || {};

    if (!name || !(email || phone) || !building_id) {
      return new Response(
        JSON.stringify({ error: 'Missing required fields' }),
        { status: 400, headers }
      );
    }

    const supabase = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, {
      auth: { persistSession: false },
    });

    // 1) Create or obtain an auth user (no OTP for early dev)
    let authUserId: string | null = existing_auth_user_id || null;

    if (!authUserId) {
      try {
        const { data: created, error: createErr } = await supabase.auth.admin.createUser({
          email: email || undefined,
          phone: phone || undefined,
          email_confirm: false,
          phone_confirm: false,
          user_metadata: { name },
          app_metadata: { source: 'proxy-registration' },
        });
        if (createErr) throw createErr;
        authUserId = created.user?.id || null;
      } catch (_err: unknown) {
        // If email/phone already registered and we cannot fetch the auth user by email,
        // create a placeholder auth user to satisfy FK for early development.
        const aliasEmail = `dev+${Date.now()}_${Math.floor(Math.random() * 1000)}@example.invalid`;
        const { data: createdAlias, error: aliasErr } = await supabase.auth.admin.createUser({
          email: aliasEmail,
          email_confirm: false,
          user_metadata: { name, aliasFor: email || phone || 'unknown' },
          app_metadata: { source: 'proxy-registration-alias' },
        });
        if (aliasErr) {
          return new Response(JSON.stringify({ error: aliasErr.message }), {
            status: 500,
            headers,
          });
        }
        authUserId = createdAlias.user?.id || null;
      }
    } else {
      // Best effort: update the existing auth user with supplied contact info
      try {
        await supabase.auth.admin.updateUserById(authUserId, {
          email: email || undefined,
          phone: phone || undefined,
          email_confirm: false,
          phone_confirm: false,
          user_metadata: { ...(name ? { name } : {}) },
        });
      } catch (updateErr) {
        console.warn('[registration] Failed to update existing auth user', updateErr);
      }
    }

    if (!authUserId) {
      return new Response(JSON.stringify({ error: 'Failed to create auth user' }), {
        status: 500,
        headers,
      });
    }

    // 2) Insert the user profile using the auth user id
    const { data: profile, error: profileErr } = await supabase
      .from('user_profiles')
      .upsert(
        {
          id: authUserId,
          name,
          email: email || null,
          phone: phone || null,
          building_id,
          unit_number: unit_number || null,
          floor_number: floor_number || null,
          avatar: profile_photo || null,
          verification_status: 'pending',
          verification_documents: Array.isArray(verification_documents)
            ? verification_documents
            : null,
          role: 'resident',
          is_active: true,
        },
        { onConflict: 'id' }
      )
      .select('id')
      .single();

    if (profileErr) {
      return new Response(JSON.stringify({ error: profileErr.message }), {
        status: 500,
        headers,
      });
    }

    return new Response(
      JSON.stringify({ success: true, userId: profile.id, requiresApproval: true }),
      { status: 200, headers }
    );
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Unexpected error';
    return new Response(JSON.stringify({ error: message }), {
      status: 500,
      headers,
    });
  }
}
