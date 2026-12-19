import { NextRequest, NextResponse } from 'next/server';

// The Apps Script side writes the row and emails the invoice PDF, which can take ~10-20 s.
// Without this the function is killed at the platform default and the order looks failed.
export const maxDuration = 60;

const MAX_FIELD = 2000;
const MAX_TOTAL = 1000000;

// بسيط: 6 محاولات لكل IP في 10 دقايق (تقليل بس، كل نسخة من السيرفر ليها الذاكرة بتاعتها)
const hits = new Map<string, number[]>();
function tooMany(ip: string) {
  const now = Date.now();
  const list = (hits.get(ip) || []).filter((t) => now - t < 10 * 60 * 1000);
  list.push(now);
  if (hits.size > 500) hits.clear();
  hits.set(ip, list);
  return list.length > 6;
}

function num(v: string | null) {
  const n = Number(String(v ?? '').replace(/[^\d.-]/g, ''));
  return Number.isFinite(n) ? n : NaN;
}

export async function POST(req: NextRequest) {
  const endpoint = process.env.SHEET_WEBHOOK_URL;
  const secret = process.env.SHEET_SECRET;

  if (!endpoint || !secret) {
    return NextResponse.json({ ok: false, error: 'not configured' }, { status: 503 });
  }

  const ip =
    req.headers.get('x-real-ip') ||
    req.headers.get('x-forwarded-for')?.split(',').pop()?.trim() ||
    'unknown';
  if (tooMany(ip)) {
    return NextResponse.json({ ok: false, error: 'too many requests' }, { status: 429 });
  }

  try {
    const form = await req.formData();
    const payload = new URLSearchParams();

    form.forEach((value, key) => {
      if (key === 'secret' || typeof value !== 'string') return;
      payload.set(key, value.slice(0, MAX_FIELD));
    });

    if (!payload.get('invoice_no') || !payload.get('client_name') || !payload.get('phone')) {
      return NextResponse.json({ ok: false, error: 'missing fields' }, { status: 400 });
    }

    const total = num(payload.get('total'));
    const deposit = num(payload.get('deposit') ?? '0');
    if (!Number.isFinite(total) || total < 0 || total > MAX_TOTAL) {
      return NextResponse.json({ ok: false, error: 'bad total' }, { status: 400 });
    }
    if (!Number.isFinite(deposit) || deposit < 0 || deposit > total) {
      return NextResponse.json({ ok: false, error: 'bad deposit' }, { status: 400 });
    }

    payload.set('secret', secret);

    const res = await fetch(endpoint, { method: 'POST', body: payload, redirect: 'follow' });
    const body = (await res.text()).trim().toLowerCase();
    const accepted = res.ok && (body.startsWith('ok') || body.startsWith('duplicate'));

    if (!accepted) {
      return NextResponse.json({ ok: false, error: 'sheet rejected the order' }, { status: 502 });
    }

    return NextResponse.json({ ok: true });
  } catch (error: any) {
    return NextResponse.json({ ok: false, error: error.message }, { status: 500 });
  }
}
