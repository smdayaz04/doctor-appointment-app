Deno.serve(async (request) => {
  if (request.method !== 'POST') return new Response(null, { status: 405 })

  const secret = Deno.env.get('BOOKING_WEBHOOK_SECRET')
  if (!secret || request.headers.get('x-booking-webhook-secret') !== secret) {
    return new Response(null, { status: 401 })
  }

  const payload = await request.json().catch(() => null)
  if (payload?.type !== 'INSERT' || payload?.table !== 'clinic_booking_alerts' || payload?.schema !== 'public') {
    return new Response(null, { status: 400 })
  }

  const token = Deno.env.get('WHATSAPP_ACCESS_TOKEN')
  const sender = Deno.env.get('WHATSAPP_PHONE_NUMBER_ID')
  const recipient = Deno.env.get('DOCTOR_WHATSAPP_NUMBER')
  const templateName = Deno.env.get('WHATSAPP_BOOKING_TEMPLATE')
  const version = Deno.env.get('WHATSAPP_GRAPH_VERSION')
  if (!token || !sender || !recipient || !templateName || !version) {
    return new Response('WhatsApp setup incomplete.', { status: 503 })
  }

  try {
    const response = await fetch(`https://graph.facebook.com/${version}/${sender}/messages`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        messaging_product: 'whatsapp',
        to: recipient,
        type: 'template',
        template: {
          name: templateName,
          language: { code: Deno.env.get('WHATSAPP_TEMPLATE_LANGUAGE') || 'en' },
        },
      }),
      signal: AbortSignal.timeout(5000),
    })
    if (!response.ok) {
      console.error('WhatsApp request rejected', response.status, payload.record?.id)
      return new Response('WhatsApp request rejected.', { status: 502 })
    }
  } catch {
    console.error('WhatsApp request failed', payload.record?.id)
    return new Response('WhatsApp request failed.', { status: 502 })
  }
  return new Response(null, { status: 204 })
})
