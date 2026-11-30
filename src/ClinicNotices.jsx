import { useEffect, useRef, useState } from 'react'
import { useLocation } from 'react-router-dom'
import { supabase } from './clinicClient'
import ClinicPushSettings from './ClinicPushSettings'
import { pushKey } from './clinicPush'

const appointmentTime = new Intl.DateTimeFormat('en-IN', {
  timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short',
})

export default function ClinicNotices({ doctor, userId, revision }) {
  const [items, setItems] = useState(null)
  const [failed, setFailed] = useState(false)
  const [permission, setPermission] = useState(() => globalThis.Notification?.permission)
  const [saving, setSaving] = useState(false)
  const seenInSession = useRef(null)
  const panel = useRef(null)
  const { hash } = useLocation()

  useEffect(() => {
    if (hash === '#notifications' && panel.current) {
      panel.current.open = true
      panel.current.scrollIntoView()
    }
  }, [hash])

  useEffect(() => {
    let active = true
    async function load() {
      const { data, error } = await supabase.from('clinic_notices')
        .select('id,kind,starts_at,seen_at').eq('recipient_id', userId)
        .is('seen_at', null).order('created_at', { ascending: false }).limit(20)
      if (!active) return
      setFailed(Boolean(error))
      if (error) return
      const previous = seenInSession.current
      seenInSession.current = new Set(data.map(({ id }) => id))
      setItems(data)
      if (!pushKey && doctor && previous && data.some(({ id }) => !previous.has(id)) &&
          globalThis.Notification?.permission === 'granted') {
        navigator.serviceWorker?.getRegistration().then((registration) => registration?.showNotification(
          'Clinic appointment update',
          { body: 'Open Doctor Dashboard to view your notifications.', tag: 'clinic-booking', icon: '/clinic-192.png' },
        )).catch(() => {})
      }
    }
    load()
    const timer = setInterval(load, 20000)
    return () => { active = false; clearInterval(timer) }
  }, [doctor, userId, revision])

  async function markRead() {
    setSaving(true)
    try {
      const ids = items.map(({ id }) => id)
      const { error } = await supabase.from('clinic_notices').update({ seen_at: new Date().toISOString() })
        .eq('recipient_id', userId).in('id', ids)
      if (error) throw error
      setItems((current) => current?.filter(({ id }) => !ids.includes(id)))
      setFailed(false)
    } catch {
      setFailed(true)
    } finally {
      setSaving(false)
    }
  }

  return (
    <details className="panel clinic-notices" id="notifications" ref={panel}>
      <summary><strong>Notifications{items?.length ? ` (${items.length}${items.length === 20 ? '+' : ''})` : ''}</strong></summary>
      {failed ? <p role="alert">Could not update notifications. The dashboard will retry.</p>
        : !items ? <p>Loading notifications…</p>
          : !items.length ? <p>No unread appointment updates.</p>
            : <ul className="appointments">{items.map((item) => (
              <li key={item.id}>
                <strong>{item.kind === 'reminder' ? 'Appointment reminder' : `Appointment ${item.kind}`}</strong>
                <p>{appointmentTime.format(new Date(item.starts_at))} IST</p>
              </li>
            ))}</ul>}
      <div className="actions">
        {!!items?.length && <button disabled={saving} onClick={markRead}>Mark these as read</button>}
        {!pushKey && doctor && permission === 'default' && <button onClick={async () => {
          setPermission(await Notification.requestPermission())
        }}>Enable browser alerts</button>}
      </div>
      {!pushKey && doctor && permission === 'granted' && <p>Browser alerts are enabled while this dashboard is open.</p>}
      <ClinicPushSettings doctor={doctor} userId={userId} />
    </details>
  )
}
