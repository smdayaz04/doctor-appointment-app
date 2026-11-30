self.addEventListener('fetch', (event) => {
  if (event.request.mode !== 'navigate') return
  event.respondWith(fetch(event.request).catch(() => new Response(
    '<!doctype html><meta name="viewport" content="width=device-width"><title>Clinic offline</title><h1>You are offline</h1><p>Reconnect to view availability or manage appointments.</p><a href="/">Try again</a>',
    { headers: { 'Content-Type': 'text/html; charset=utf-8' } },
  )))
})

self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
    const dashboard = windows.find((window) => new URL(window.url).pathname.replace(/\/$/, '') === '/doctor')
    if (dashboard) await dashboard.focus()
    else await self.clients.openWindow('/doctor')
  })())
})
