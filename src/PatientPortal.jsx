import { useEffect, useRef, useState } from 'react'
import { supabase } from './clinicClient'
import { doctor, maps } from './clinicDetails'

const zone = 'Asia/Kolkata'
const time = new Intl.DateTimeFormat('en-IN', { timeZone: zone, hour: 'numeric', minute: '2-digit' })
const dateTime = new Intl.DateTimeFormat('en-IN', { timeZone: zone, dateStyle: 'medium', timeStyle: 'short' })
const dateKey = (date) => new Intl.DateTimeFormat('en-CA', { timeZone: zone }).format(date)

export default function PatientPortal({ user, admin = false }) {
  const [status, setStatus] = useState(null)
  const [day, setDay] = useState(() => dateKey(new Date()))
  const [slots, setSlots] = useState(null)
  const [slot, setSlot] = useState('')
  const [name, setName] = useState('')
  const [reason, setReason] = useState('')
  const [editing, setEditing] = useState(null)
  const [appointments, setAppointments] = useState(null)
  const [revision, setRevision] = useState(0)
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState('')
  const [error, setError] = useState('')
  const [slotError, setSlotError] = useState('')
  const [listError, setListError] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [confirmationPassword, setConfirmationPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [passwordFeedback, setPasswordFeedback] = useState(null)
  const [newBookings, setNewBookings] = useState(0)
  const [alertPermission, setAlertPermission] = useState(() => globalThis.Notification?.permission)
  const knownBookings = useRef(null)
  const userId = user.id

  useEffect(() => {
    if (!supabase) return
    let active = true
    async function load() {
      const { data, error } = await supabase.from('clinic_status').select('available,updated_at').single()
      if (active) setStatus(error ? null : data)
    }
    load()
    const timer = setInterval(load, 20000)
    return () => { active = false; clearInterval(timer) }
  }, [revision])

  useEffect(() => {
    if (!supabase || admin) return
    let active = true
    async function load() {
      const { data, error } = await supabase.rpc('clinic_slots', { p_day: day })
      if (!active) return
      setSlots(data || [])
      setSlotError(error ? 'Could not load appointment times. Please try again.' : '')
      setSlot((value) => data?.some((item) => item.starts_at === value) ? value : '')
    }
    load()
    return () => { active = false }
  }, [admin, day, revision])

  useEffect(() => {
    if (!userId) return
    let active = true
    async function load() {
      const query = supabase.from('clinic_appointments')
        .select('id,patient_id,patient_name,reason,starts_at,cancelled_at')
        .order('starts_at', { ascending: false })
      const list = await (admin ? query : query.eq('patient_id', userId))
      if (!active) return
      if (admin && list.data) {
        const ids = new Set(list.data.map((booking) => booking.id))
        const count = knownBookings.current
          ? list.data.filter((booking) => !booking.cancelled_at && !knownBookings.current.has(booking.id)).length
          : 0
        knownBookings.current = ids
        if (count) {
          setNewBookings((total) => total + count)
          if (globalThis.Notification?.permission === 'granted') {
            navigator.serviceWorker?.getRegistration().then((registration) => registration?.showNotification(
              'New clinic booking',
              { body: 'Open Doctor Dashboard to see the schedule.', tag: 'clinic-booking', icon: '/clinic-192.png' },
            )).catch(() => {})
          }
        }
      }
      setAppointments(list.data || [])
      setListError(list.error ? 'Could not load appointments. Please try again.' : '')
    }
    load()
    const timer = setInterval(load, 20000)
    return () => { active = false; clearInterval(timer) }
  }, [admin, userId, revision])

  async function run(action, message) {
    setBusy(true)
    setError('')
    setNotice('')
    try {
      const { error } = await action()
      if (error) throw error
      setNotice(message)
      return true
    } catch (failure) {
      setError(failure.message || 'Something went wrong. Please try again.')
      return false
    } finally {
      setBusy(false)
      setRevision((value) => value + 1)
    }
  }

  function signOut() {
    return run(() => supabase.auth.signOut(), '')
  }

  async function save(event) {
    event.preventDefault()
    const params = editing
      ? { p_starts_at: slot, p_appointment_id: editing.id }
      : { p_starts_at: slot, p_patient_name: name, p_reason: reason }
    const confirmedTime = dateTime.format(new Date(slot))
    const confirmation = editing ? `Appointment rescheduled to ${confirmedTime} IST.` : `Appointment confirmed for ${confirmedTime} IST.`
    if (await run(() => supabase.rpc('save_clinic_appointment', params), confirmation)) {
      setEditing(null)
      setName('')
      setReason('')
      setSlot('')
    }
  }

  function reschedule(appointment) {
    setEditing(appointment)
    setSlot('')
    document.getElementById('booking')?.scrollIntoView()
  }

  const statusLabel = status?.available === true ? 'Available now'
    : status?.available === false ? 'Unavailable now' : 'Live status not set'
  const now = Date.now()
  const upcoming = (appointments || []).filter((item) => !item.cancelled_at && Date.parse(item.starts_at) > now)
  const history = (appointments || []).filter((item) => item.cancelled_at || Date.parse(item.starts_at) <= now)
  const scheduleGroups = [
    ['Upcoming appointments', [...upcoming].reverse(), 'No upcoming appointments.'],
    ['Appointment history', history, 'No past or cancelled appointments.'],
  ]
  const statusClass = status?.available === true ? ' is-available' : status?.available === false ? ' is-unavailable' : ''

  return (
    <main className={`wrap portal-main${admin ? ' doctor-main' : ''}`}>
      <header className="portal-heading">
        <div><h1>{admin ? 'Doctor Dashboard' : 'Appointment booking'}</h1></div>
        <button type="button" disabled={busy} onClick={signOut}>Sign out</button>
      </header>
      <nav className="portal-nav" aria-label="Portal navigation">
        {admin ? <><a href="#appointments">Schedule</a><a href="#availability">Availability</a></>
          : <><a href="#booking">Book appointment</a><a href="#appointments">My appointments</a></>}
        {user.email_confirmed_at && <a href="#account-security">Account security</a>}
      </nav>
      {(notice || error) && <div className="portal-feedback">
        {notice && <p className="feedback" role="status">{notice}</p>}
        {error && <p className="feedback error" role="alert">{error}</p>}
      </div>}
      {!admin && <section className={`patient-status${statusClass}`} aria-live="polite">
        <div><p className="eyebrow">Doctor availability</p><h2>{statusLabel}</h2></div>
        <p>{doctor}{status?.updated_at && <> · Updated {dateTime.format(new Date(status.updated_at))} IST</>}</p>
      </section>}
      <div className={admin ? 'doctor-workspace' : undefined}>
      {!admin && <div className="portal-grid">
        <section className="panel" id="booking">
          <h2>{editing ? 'Reschedule appointment' : 'Book an appointment'}</h2>
          {editing && <p>Current time · {dateTime.format(new Date(editing.starts_at))}</p>}
          <form onSubmit={save}>
            <label>Appointment date
              <input type="date" required value={day} min={dateKey(new Date())}
                max={dateKey(new Date(Date.now() + 30 * 86400000))}
                onChange={(event) => { setDay(event.target.value); setSlots(null); setSlot(''); setSlotError('') }} />
            </label>
            <fieldset><legend>Available times (IST)</legend>
              {slotError ? <p role="alert">{slotError} <button type="button" onClick={() => setRevision(revision + 1)}>Retry</button></p>
                : !slots ? <p>Loading times…</p>
                : !slots.length ? <p>No times available. Choose another date.</p>
                : <div className="slots">{slots.map(({ starts_at }) => (
                  <label className="slot" key={starts_at}>
                    <input type="radio" name="slot" checked={slot === starts_at} onChange={() => setSlot(starts_at)} />
                    <span>{time.format(new Date(starts_at))}</span>
                  </label>
                ))}</div>}
            </fieldset>
            {!editing && <>
              <label>Patient name<input required maxLength={100} value={name} onChange={(event) => setName(event.target.value)} autoComplete="name" /></label>
              <label>Reason for visit<textarea required maxLength={300} rows={3} value={reason} onChange={(event) => setReason(event.target.value)} /></label>
            </>}
            <div className="actions">
              <button className="primary" disabled={busy || !slot}>{editing ? 'Save new time' : 'Confirm appointment'}</button>
              {editing && <button type="button" onClick={() => setEditing(null)}>Keep current time</button>}
            </div>
          </form>
        </section>
        <aside className="panel portal-details">
          <p className="eyebrow">Clinic information</p>
          <h2>{doctor}</h2>
          <h3>Clinic hours</h3><p>Monday–Saturday<br />4:30–9:30 p.m. IST</p>
          <a href={maps} target="_blank" rel="noreferrer">Get directions ↗</a>
        </aside>
      </div>}

      <section className="panel" id="appointments">
        <h2>{admin ? 'Clinic schedule' : 'My appointments'}</h2>
        {admin && newBookings > 0 && <div className="booking-notice" role="status">
          <strong>{newBookings} new {newBookings === 1 ? 'booking' : 'bookings'}</strong>
          <button type="button" onClick={() => setNewBookings(0)}>Mark as seen</button>
        </div>}
        {listError ? <p role="alert">{listError} <button onClick={() => setRevision(revision + 1)}>Retry</button></p>
          : !appointments ? <p>Loading appointments…</p>
          : admin ? <div className="schedule-groups">{scheduleGroups.map(([title, bookings, empty]) => (
            <section key={title}>
              <h3>{title}</h3>
              {bookings.length ? <ul className="schedule-list">{bookings.map((booking) => (
                <li key={booking.id}>
                  <div><strong>{booking.patient_name}</strong><p>{booking.reason}</p></div>
                  <div><time dateTime={booking.starts_at}>{dateTime.format(new Date(booking.starts_at))} IST</time>
                    <p>{booking.cancelled_at ? 'Cancelled' : Date.parse(booking.starts_at) <= now ? 'Past appointment' : 'Booked'}</p></div>
                </li>
              ))}</ul> : <p>{empty}</p>}
            </section>
          ))}</div>
          : !appointments.length ? <p>No appointments yet.</p>
          : <ul className="appointments">{appointments.map((appointment) => (
            <li key={appointment.id}>
              <strong>{dateTime.format(new Date(appointment.starts_at))}</strong>
              <p>{appointment.patient_name} · {appointment.cancelled_at ? 'Cancelled' : new Date(appointment.starts_at) <= new Date() ? 'Past appointment' : 'Booked'}</p>
              <p>{appointment.reason}</p>
              {!appointment.cancelled_at && new Date(appointment.starts_at) > new Date() && appointment.patient_id === userId && <div className="actions">
                <button disabled={busy} onClick={() => reschedule(appointment)}>Reschedule</button>
                <button disabled={busy} onClick={async () => {
                  if (!window.confirm('Cancel this appointment?')) return
                  const cancelled = await run(() => supabase.rpc('cancel_clinic_appointment', { p_id: appointment.id }), 'Appointment cancelled.')
                  if (cancelled && editing?.id === appointment.id) setEditing(null)
                }}>Cancel booking</button>
              {admin && <section className="panel dashboard-availability" id="availability">
        <h2>Availability</h2>
        <p>Live status · {statusLabel}{status?.updated_at && <> · {dateTime.format(new Date(status.updated_at))}</>}</p>
        <p>Signed-in patients see this status. Appointment slots follow the clinic’s regular hours.</p>
        <div className="actions">
          <button className="primary" disabled={busy || status?.available === true} onClick={() => run(() => supabase.rpc('set_clinic_availability', { p_available: true }), 'Availability updated.')}>I am available</button>
          <button disabled={busy || status?.available === false} onClick={() => run(() => supabase.rpc('set_clinic_availability', { p_available: false }), 'Availability updated.')}>I am unavailable</button>
        </div>
        <h3 className="alert-heading">Booking alerts</h3>
        <p>New bookings appear in the schedule while this dashboard is open.</p>
        {alertPermission === 'default' && <button onClick={async () => {
          setAlertPermission(await Notification.requestPermission())
        }}>Enable browser alerts</button>}
        {alertPermission === 'granted' && <p>Browser alerts are enabled on this device.</p>}
        {alertPermission === 'denied' && <p>Browser alerts are blocked in this browser. The schedule still updates.</p>}
      </section>}
      </div>}
            </li>
          ))}</ul>}
      </section>
      </div>
      {user.email_confirmed_at && <section className="panel" id="account-security">
        <h2>Account security</h2>
        <p>Signed in as <strong>{user.email}</strong>. Set a password to log in with this email next time.</p>
        <form onSubmit={async (event) => {
          event.preventDefault()
          if (newPassword !== confirmationPassword) {
            setPasswordFeedback({ error: true, text: 'The passwords do not match.' })
            return
          }
          setBusy(true)
          setPasswordFeedback(null)
          try {
            const { error } = await supabase.auth.updateUser({ password: newPassword })
            if (error) throw error
            setNewPassword('')
            setConfirmationPassword('')
            setShowPassword(false)
            setPasswordFeedback({ error: false, text: 'Password saved.' })
          } catch (failure) {
            setPasswordFeedback({ error: true, text: failure.message || 'Could not save the password.' })
          } finally {
            setBusy(false)
          }
        }}>
          <label>New password
            <input type={showPassword ? 'text' : 'password'} autoComplete="new-password" required minLength={12}
              value={newPassword} onChange={(event) => setNewPassword(event.target.value)} />
          </label>
          <label>Confirm password
            <input type={showPassword ? 'text' : 'password'} autoComplete="new-password" required
              value={confirmationPassword} onChange={(event) => setConfirmationPassword(event.target.value)} />
          </label>
          <label className="show-password"><input type="checkbox" checked={showPassword}
            onChange={(event) => setShowPassword(event.target.checked)} /> Show passwords</label>
          <p>Use at least 12 characters.</p>
          <button className="primary" disabled={busy}>Save password</button>
          {passwordFeedback && <p role={passwordFeedback.error ? 'alert' : 'status'}
            className={passwordFeedback.error ? 'feedback error' : 'feedback'}>{passwordFeedback.text}</p>}
        </form>
      </section>}
    </main>
  )
}
