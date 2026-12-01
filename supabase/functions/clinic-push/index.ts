import { createClient } from 'npm:@supabase/supabase-js@2'
import webpush from 'npm:web-push@3.6.7'

const endpointPattern = /^https:\/\/(fcm\.googleapis\.com|([a-z0-9-]+\.)?push\.apple\.com|updates\.push\.services\.mozilla\.com|[a-z0-9-]+\.notify\.windows\.com)\//

const messages: Record<string, [string, string]> = {
  booked: ['Clinic appointment booking update', 'Open the clinic website to check the appointment status.'],
  rescheduled: ['Clinic appointment rescheduled', 'Open the clinic website to check the new time.'],
  cancelled: ['Clinic appointment cancelled', 'Open the clinic website for details.'],
  reminder: ['Your dental appointment is coming up', 'Your appointment is in about one hour. Open the clinic website for details.'],
  available: ['The doctor is available now', 'Open the clinic website to check availability.'],
}

Deno.serve(async (request) => {
  if (request.method !== 'POST') return new Response(null, { status: 405 })
  const secret = Deno.env.get('CLINIC_PUSH_CRON_TOKEN')
  if (!secret || request.headers.get('x-clinic-push-token') !== secret) return new Response(null, { status: 401 })
  const publicKey = Deno.env.get('CLINIC_VAPID_PUBLIC')
  const privateKey = Deno.env.get('CLINIC_VAPID_PRIVATE')
  const subject = Deno.env.get('CLINIC_VAPID_SUBJECT')
  if (!publicKey || !privateKey || !subject) return new Response(null, { status: 503 })

  const client = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!)
  const { error: remindersError } = await client.rpc('generate_clinic_reminders')
  if (remindersError) return new Response('Reminder generation failed.', { status: 500 })
  const { data, error } = await client.rpc('claim_clinic_push_jobs')
  if (error) return new Response('Could not claim push jobs.', { status: 500 })

  await Promise.all(data.map(async (job: {
    job_id: string; device_id: string; endpoint: string; p256dh: string; auth_key: string; kind: string; for_doctor: boolean
  }) => {
    if (!endpointPattern.test(job.endpoint) || !messages[job.kind]) {
      await client.from('clinic_push_jobs').delete().eq('id', job.job_id)
      return
    }
    const [title, body] = messages[job.kind]
    try {
      await webpush.sendNotification({
        endpoint: job.endpoint, keys: { p256dh: job.p256dh, auth: job.auth_key },
      }, JSON.stringify({
        title, body, path: job.for_doctor ? '/doctor' : '/portal', tag: job.job_id,
      }), { vapidDetails: { subject, publicKey, privateKey }, TTL: 300, timeout: 6000 })
      await client.from('clinic_push_jobs').delete().eq('id', job.job_id)
    } catch (failure) {
      const status = (failure as { statusCode?: number }).statusCode
      if (status === 404 || status === 410) {
        await client.from('clinic_push_devices').delete().eq('id', job.device_id)
      } else {
        console.warn('Push provider request failed', status || 'network error')
      }
    }
  }))
  return new Response(null, { status: 204 })
})
