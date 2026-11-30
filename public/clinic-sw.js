self.addEventListener('fetch', (event) => {
  if (event.request.mode !== 'navigate') return
  event.respondWith(fetch(event.request).catch(() => new Response(
    '<!doctype html><meta name="viewport" content="width=device-width"><title>Clinic offline</title><h1>You are offline</h1><p>Reconnect to view availability or manage appointments.</p><a href="/">Try again</a>',
    { headers: { 'Content-Type': 'text/html; charset=utf-8' } },
  )))
})

self.addEventListener('push', (event) => {
  let message
  try { message = event.data?.json() } catch { return }
  if (!message?.title || !message?.body) return
  event.waitUntil(self.registration.showNotification(message.title, {
    body: message.body, tag: message.tag, icon: '/clinic-192.png',
    data: { path: message.path === '/doctor' ? '/doctor' : '/portal' },
  }))
})

self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  const path = event.notification.data?.path === '/portal' ? '/portal' : '/doctor'
  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
    const portal = windows.find((window) => new URL(window.url).pathname.replace(/\/$/, '') === path)
    if (portal) {
      await portal.navigate(`${path}#notifications`)
      await portal.focus()
    } else await self.clients.openWindow(`${path}#notifications`)
  })())
})
