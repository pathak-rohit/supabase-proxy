import { NextResponse } from 'next/server'
import { createClient } from '@supabase/supabase-js'
import { authorize, withCors } from '../_lib/auth'

export const dynamic = 'force-dynamic'

const SUPABASE_URL = process.env.SUPABASE_URL!
const SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY!

function getClient() {
  return createClient(SUPABASE_URL, SERVICE_ROLE_KEY, { auth: { persistSession: false } })
}

export async function OPTIONS(req: Request) {
  return new Response(null, { status: 204, headers: withCors(req) })
}

export async function GET(req: Request) {
  const headers = withCors(req)
  const authz = authorize(req)
  if (!authz.ok) return authz.res

  try {
    const { searchParams } = new URL(req.url)
    const buildingId = searchParams.get('buildingId') || undefined

    const supabase = getClient()
    let query = supabase
      .from('announcements')
      .select(`
        *,
        buildings (
          id,
          name
        ),
        user_profiles!announcements_author_id_fkey (
          id,
          name
        )
      `)
      .order('created_at', { ascending: false })

    if (buildingId) query = query.eq('building_id', buildingId)

    const { data, error } = await query
    if (error) {
      return NextResponse.json({ error: error.message }, { status: 500, headers })
    }
    return NextResponse.json({ data: data || [] }, { status: 200, headers })
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err)
    return NextResponse.json({ error: message }, { status: 500, headers })
  }
}

export async function POST(req: Request) {
  const headers = withCors(req)
  const authz = authorize(req)
  if (!authz.ok) return authz.res

  try {
    const body = await req.json()
    const { building_id, author_id, title, content, priority, is_pinned, expires_at, send_notification } = body || {}

    if (!building_id || !author_id || !title || !content) {
      return NextResponse.json({ error: 'Missing required fields' }, { status: 400, headers })
    }

    const supabase = getClient()
    const { data, error } = await supabase
      .from('announcements')
      .insert({
        building_id,
        author_id,
        title,
        content,
        priority: priority || 'normal',
        is_pinned: !!is_pinned,
        expires_at: expires_at || null,
        views_count: 0,
      })
      .select(`
        *,
        buildings ( id, name ),
        user_profiles!announcements_author_id_fkey ( id, name )
      `)
      .single()

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 500, headers })
    }

    // Best-effort notifications: create notification rows for approved residents
    if (send_notification && data) {
      try {
        const { data: residents, error: rerr } = await supabase
          .from('user_profiles')
          .select('id')
          .eq('building_id', building_id)
          .eq('verification_status', 'approved')

        if (!rerr && (residents?.length || 0) > 0) {
          const notifications = (residents as { id: string }[]).map((r) => ({
            user_id: r.id,
            announcement_id: data.id,
            title,
            body: content.length > 100 ? content.substring(0, 100) + '...' : content,
            type: 'announcement',
            sent_at: new Date().toISOString(),
          }))
          await supabase.from('notifications').insert(notifications)
        }
      } catch (notifyErr: unknown) {
        console.warn('Announcement notifications error:', notifyErr)
      }
    }

    return NextResponse.json({ data }, { status: 201, headers })
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err)
    return NextResponse.json({ error: message }, { status: 500, headers })
  }
}
