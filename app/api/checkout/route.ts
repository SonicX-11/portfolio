import { NextRequest, NextResponse } from 'next/server';

const MAX_FIELD = 2000;

export async function POST(req: NextRequest) {
  const endpoint = process.env.SHEET_WEBHOOK_URL;
  const secret = process.env.SHEET_SECRET;

  if (!endpoint || !secret) {
    return NextResponse.json({ ok: false, error: 'not configured' }, { status: 503 });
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

    payload.set('secret', secret);

    const res = await fetch(endpoint, { method: 'POST', body: payload, redirect: 'follow' });
    if (!res.ok) {
      return NextResponse.json({ ok: false, error: 'sheet rejected the order' }, { status: 502 });
    }

    return NextResponse.json({ ok: true });
  } catch (error: any) {
    return NextResponse.json({ ok: false, error: error.message }, { status: 500 });
  }
}
