import { useEffect, useRef, useState } from 'react'
import { useLocation } from 'react-router-dom'
import { Link } from 'react-router-dom'
import { supabase } from './clinicClient'
import ClinicPushSettings from './ClinicPushSettings'
import { clinicAlertsEnabled, pushKey, showClinicAlert } from './clinicPush'

const appointmentTime = new Intl.DateTimeFormat('en-IN', {
  timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short',
})

export default function ClinicNotices({ doctor, userId, revision, hidden = false, onUnread }) {
  const [items, setItems] = useState(null)
  const [failed, setFailed] = useState(false)
  const [permission, setPermission] = useState(() => globalThis.Notification?.permission)
  const [saving, setSaving] = useState(false)
  const [showRead, setShowRead] = useState(false)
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
        .select('id,kind,starts_at,seen_at,created_at,appointment_id,record_id,invoice_id').eq('recipient_id', userId)
        .order('seen_at', { ascending: false, nullsFirst: true }).order('created_at', { ascending: false }).limit(50)
      if (!active) return
      setFailed(Boolean(error))
      if (error) return
      const previous = seenInSession.current
      seenInSession.current = new Set(data.map(({ id }) => id))
      setItems(data)
      if (!pushKey && (doctor || clinicAlertsEnabled(userId)) && previous && data.some(({ id, seen_at }) => !seen_at && !previous.has(id)) &&
          globalThis.Notification?.permission === 'granted') {
        showClinicAlert(doctor).catch(() => {})
      }
    }
    load()
    const timer = setInterval(load, 20000)
    return () => { active = false; clearInterval(timer) }
  }, [doctor, userId, revision])

  useEffect(() => {
    onUnread?.(items?.filter((item) => !item.seen_at).length ?? 0)
  }, [items, onUnread])

  async function markRead(id) {
    setSaving(true)
    try {
      const seenAt = new Date().toISOString()
      const update = supabase.from('clinic_notices').update({ seen_at: seenAt })
        .eq('recipient_id', userId).is('seen_at', null)
      const { error: failure } = await (id ? update.eq('id', id) : update)
      if (failure) throw failure
      setItems((current) => current?.map((item) => !item.seen_at && (!id || item.id === id) ? { ...item, seen_at: seenAt } : item))
      setFailed(false)
    } catch {
      setFailed(true)
    } finally {
      setSaving(false)
    }
  }

  const unread = items?.filter((item) => !item.seen_at) || []
  const shown = showRead ? items : unread
  const labels = { booked: 'Appointment booked or requested', confirmed: 'Appointment confirmed', rejected: 'Appointment request declined',
    cancelled: 'Appointment cancelled', rescheduled: 'Appointment rescheduled', 'change requested': 'New appointment time requested',
    'change declined': 'Appointment time change declined', reminder: 'Appointment reminder',
    'prescription available': 'Prescription available', 'follow-up reminder': 'Follow-up reminder', 'payment recorded': 'Payment recorded' }
  return (
    <details className="panel clinic-notices" id="notifications" ref={panel} hidden={hidden}>
      <summary><strong>Notifications{unread.length ? ` (${unread.length}${unread.length === 50 ? '+' : ''})` : ''}</strong></summary>
      {failed ? <p role="alert">Could not update notifications. The dashboard will retry.</p>
        : !items ? <p>Loading notifications…</p>
          : !shown.length ? <p>{showRead ? 'No recent notifications.' : 'No unread updates.'}</p>
            : <ul className="appointments">{shown.map((item) => (
              <li key={item.id}>
                <strong>{labels[item.kind] || 'Clinic update'}</strong>
                <p>{appointmentTime.format(new Date(item.created_at))} IST · {item.seen_at ? 'Read' : 'Unread'}</p>
                {item.appointment_id ? <Link to={doctor ? `/doctor?view=appointments&appointment=${item.appointment_id}` : `/portal?appointment=${item.appointment_id}#appointments`}>View appointment</Link>
                  : <Link to={`/portal?view=records${item.invoice_id ? "&action=billing" : item.kind === "prescription available" ? "&action=prescription" : ""}`}>Open records and billing</Link>}
                {!item.seen_at && <button type="button" disabled={saving} onClick={() => markRead(item.id)}>Mark as read</button>}
              </li>
            ))}</ul>}
      <div className="actions">
        {!!unread.length && <button disabled={saving} onClick={() => markRead()}>Mark all as read</button>}
        {!!items?.length && <button type="button" aria-pressed={showRead} onClick={() => setShowRead((value) => !value)}>
          {showRead ? 'Show unread only' : 'Show read updates'}</button>}
        {!pushKey && doctor && permission === 'default' && <button onClick={async () => {
          setPermission(await Notification.requestPermission())
        }}>Enable browser alerts</button>}
      </div>
      {!pushKey && doctor && permission === 'granted' && <p>Browser alerts are enabled while this dashboard is open.</p>}
      <ClinicPushSettings doctor={doctor} userId={userId} />
    </details>
  )
}
