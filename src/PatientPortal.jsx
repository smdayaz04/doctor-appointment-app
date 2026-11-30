import { useEffect, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { supabase } from './clinicClient'
import { doctor, maps } from './clinicDetails'
import ClinicNotices from './ClinicNotices'
import { removeClinicPush } from './clinicPush'

const zone = 'Asia/Kolkata'
const time = new Intl.DateTimeFormat('en-IN', { timeZone: zone, hour: 'numeric', minute: '2-digit' })
const dateTime = new Intl.DateTimeFormat('en-IN', { timeZone: zone, dateStyle: 'medium', timeStyle: 'short' })
const dateKey = (date) => new Intl.DateTimeFormat('en-CA', { timeZone: zone }).format(date)
const genderOptions = ['Female', 'Male', 'Non-binary', 'Other', 'Prefer not to say']

function patientDetails(appointment) {
  return [
    appointment.patient_age == null ? '' : `Age ${appointment.patient_age}`,
    appointment.patient_gender,
  ].filter(Boolean).join(' · ')
}

export default function PatientPortal({ user, admin = false }) {
  const [status, setStatus] = useState(null)
  const [day, setDay] = useState(() => dateKey(new Date()))
  const [slots, setSlots] = useState(null)
  const [slot, setSlot] = useState('')
  const [name, setName] = useState('')
  const [patientAge, setPatientAge] = useState('')
  const [patientGender, setPatientGender] = useState('')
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
  const [params] = useSearchParams()
  const accountSettings = params.get('view') === 'settings'
  const showDirectory = admin && params.get('view') === 'patients'
  const patientId = params.get('patient')
  const [profile, setProfile] = useState(undefined)
  const [profileError, setProfileError] = useState(false)
  const [profileName, setProfileName] = useState('')
  const [profileAge, setProfileAge] = useState('')
  const [patientVisits, setPatientVisits] = useState(null)
  const [verificationSent, setVerificationSent] = useState(false)
  const [verificationCode, setVerificationCode] = useState('')
  const [doctorBooking, setDoctorBooking] = useState(false)
  const [patientEmail, setPatientEmail] = useState('')
  const [directory, setDirectory] = useState(null)
  const [directoryError, setDirectoryError] = useState(false)
  const [patientSearch, setPatientSearch] = useState('')
  const userId = user.id
  const accountMenu = useRef(null)
  const basePath = admin ? '/doctor' : '/portal'
  const needsProfile = !admin && profile !== undefined && profile?.age == null
  const focusedPage = accountSettings || needsProfile || (admin && patientId)

  useEffect(() => {
    let active = true
    supabase.from('clinic_profiles').select('display_name,age').eq('user_id', userId).maybeSingle()
      .then(({ data, error }) => {
        if (!active) return
        setProfileError(Boolean(error))
        if (error) return
        setProfile(data)
        setProfileName(data?.display_name || '')
        setProfileAge(data?.age?.toString() || '')
      })
    return () => { active = false }
  }, [userId, revision])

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
    if (!supabase || (admin && !doctorBooking)) return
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
  }, [admin, doctorBooking, day, revision])

  useEffect(() => {
    if (!admin) return
    let active = true
    function load() {
      supabase.rpc('clinic_patient_directory').then(({ data, error }) => {
        if (active) {
          setDirectory(data || [])
          setDirectoryError(Boolean(error))
        }
      })
    }
    load()
    const timer = setInterval(load, 20000)
    return () => { active = false; clearInterval(timer) }
  }, [admin, revision])

  const selectedPatient = admin && directory?.find((patient) => patient.patient_id === patientId)
  const selectedId = selectedPatient?.patient_id
  useEffect(() => {
    if (!selectedId) return
    let active = true
    supabase.from('clinic_appointments').select('id,starts_at,patient_name,patient_age,patient_gender,reason,cancelled_at')
      .eq('patient_id', selectedId).order('starts_at', { ascending: false })
      .then(({ data, error }) => {
        if (active) setPatientVisits({ id: selectedId, data, error })
      })
    return () => { active = false }
  }, [selectedId, revision])

  useEffect(() => {
    if (!userId) return
    let active = true
    async function load() {
      const query = supabase.from('clinic_appointments')
        .select('id,patient_id,patient_name,patient_age,patient_gender,reason,starts_at,cancelled_at')
        .order('starts_at', { ascending: false })
      const list = await (admin ? query : query.eq('patient_id', userId))
      if (!active) return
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
    return run(async () => {
      await removeClinicPush().catch(() => {})
      return supabase.auth.signOut()
    }, '')
  }

  async function save(event) {
    event.preventDefault()
    const params = editing
      ? { p_starts_at: slot, p_appointment_id: editing.id }
      : { p_starts_at: slot, p_patient_name: name, p_reason: reason,
        p_patient_age: patientAge === '' ? null : Number(patientAge), p_patient_gender: patientGender }
    const confirmedTime = dateTime.format(new Date(slot))
    const confirmation = editing ? `Appointment rescheduled to ${confirmedTime} IST.` : `Appointment confirmed for ${confirmedTime} IST.`
    const saveBooking = admin
      ? () => supabase.rpc('book_for_clinic_patient_with_details', { ...params, p_email: patientEmail })
      : () => supabase.rpc('save_clinic_appointment_with_details', params)
    if (await run(saveBooking, confirmation)) {
      setEditing(null)
      setName('')
      setPatientAge('')
      setPatientGender('')
      setReason('')
      setSlot('')
      setDoctorBooking(false)
      setPatientEmail('')
    }
  }

  function startPatientBooking(patient) {
    setName(patient?.patient_name || '')
    setPatientAge('')
    setPatientGender('')
    setPatientEmail(patient?.email || '')
    setReason('')
    setSlot('')
    setDoctorBooking(true)
    requestAnimationFrame(() => document.getElementById('booking')?.scrollIntoView())
  }

  async function requestPasswordCode() {
    setBusy(true)
    setPasswordFeedback(null)
    try {
      const { error } = await supabase.auth.reauthenticate()
      if (error) throw error
      setVerificationSent(true)
      setVerificationCode('')
    } catch {
      setPasswordFeedback({ error: true, text: 'Could not send a verification code. Please try again later.' })
    } finally {
      setBusy(false)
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
    <main className={`wrap portal-main${focusedPage ? ' portal-main-focused' : ''}`}>
      <header className="portal-heading">
        <div><h1>{accountSettings ? 'Account settings' : selectedPatient ? 'Patient profile'
          : showDirectory ? 'Patient accounts' : needsProfile ? 'Complete your account profile'
          : admin ? 'Doctor Dashboard' : 'Appointment booking'}</h1></div>
        <div className="actions">
          {accountSettings ? <Link className="button" to={basePath}>Back to {admin ? 'dashboard' : 'appointments'}</Link>
            : null}
          <details className="account-menu" ref={accountMenu} onBlur={(event) => {
            if (!event.currentTarget.contains(event.relatedTarget)) event.currentTarget.open = false
          }} onKeyDown={(event) => {
            if (event.key === 'Escape') {
              event.currentTarget.open = false
              event.currentTarget.querySelector('summary')?.focus()
            }
          }}>
            <summary className="button" aria-label="Account options" title="Account options">
              <span aria-hidden="true">•••</span>
            </summary>
            <div className="account-menu-panel">
              {user.email_confirmed_at && !accountSettings && !needsProfile &&
                <Link to={`${basePath}?view=settings`} onClick={() => { accountMenu.current.open = false }}>Account settings</Link>}
              {!needsProfile && <Link to={`${basePath}#notifications`} onClick={() => { accountMenu.current.open = false }}>Notifications</Link>}
              <button type="button" disabled={busy} onClick={signOut}>Sign out</button>
            </div>
          </details>
        </div>
      </header>
      {!accountSettings && !patientId && !needsProfile && <nav className="portal-nav" aria-label="Portal navigation">
        {admin ? <><Link to="/doctor#availability">Availability</Link><Link to="/doctor#appointments">Schedule</Link><Link to="/doctor?view=patients">Patients</Link></>
          : <><a href="#booking">Book appointment</a><a href="#appointments">My appointments</a></>}
      </nav>}
      {(notice || error) && <div className="portal-feedback">
        {notice && <p className="feedback" role="status">{notice}</p>}
        {error && <p className="feedback error" role="alert">{error}</p>}
      </div>}
      {(!admin || accountSettings) && profile === undefined ? (
        <section className="panel">
          {profileError ? <p role="alert">Could not load your profile. <button onClick={() => setRevision(revision + 1)}>Retry</button></p>
            : <p role="status">Loading your profile…</p>}
        </section>
      ) : accountSettings || needsProfile ? (
        <section className="panel account-settings">
          <h2>Profile details</h2>
          <p>Signed in as <strong>{user.email}</strong>.</p>
          {!admin && <p>Enter your own details as the account holder. When you book, enter the name of the person coming to the clinic.</p>}
          <form onSubmit={(event) => {
            event.preventDefault()
            run(() => supabase.rpc('save_clinic_profile', {
              p_display_name: profileName, p_age: profileAge === '' ? null : Number(profileAge),
            }), 'Profile saved.')
          }}>
            <label>{admin ? 'Display name' : 'Account holder’s full name'}<input required maxLength={100} autoComplete="name"
              value={profileName} onChange={(event) => setProfileName(event.target.value)} /></label>
            {!admin && <label>Age (years)<input type="number" required min={0} max={120} step={1}
              value={profileAge} onChange={(event) => setProfileAge(event.target.value)} /></label>}
            <button className="primary" disabled={busy}>{needsProfile ? 'Save profile and continue' : 'Save profile'}</button>
          </form>
        </section>
      ) : admin && patientId ? (
        <section className="panel">
          <Link to="/doctor?view=patients">Back to patient accounts</Link>
          {directoryError ? <p role="alert">Could not load the patient profile.</p> : !directory ? <p>Loading patient…</p>
            : !selectedPatient ? <p>Patient profile unavailable.</p> : <>
              <h2>{selectedPatient.patient_name}</h2>
              <p>{selectedPatient.email} · {selectedPatient.age == null ? 'Age not provided' : `Age ${selectedPatient.age}`}</p>
              <p>Account created {dateTime.format(new Date(selectedPatient.signed_up_at))} IST</p>
              <h3>Appointments</h3>
              {patientVisits?.id !== selectedId ? <p>Loading appointments…</p> : patientVisits.error ? (
                <p role="alert">Could not load appointments. <button onClick={() => setRevision(revision + 1)}>Retry</button></p>
              ) : !patientVisits.data?.length ? <p>No appointments yet.</p> : <ul className="schedule-list">
                {patientVisits.data.map((visit) => <li key={visit.id}>
                  <div><strong>{dateTime.format(new Date(visit.starts_at))} IST</strong><p>Patient: {visit.patient_name}</p>
                    {patientDetails(visit) && <p>{patientDetails(visit)}</p>}<p>{visit.reason}</p></div>
                  <p>{visit.cancelled_at ? 'Cancelled' : Date.parse(visit.starts_at) <= now ? 'Past appointment' : 'Booked'}</p>
                </li>)}
              </ul>}
            </>}
        </section>
      ) : <>
      {!admin && <section className={`patient-status${statusClass}`} aria-live="polite">
        <div><p className="eyebrow">Doctor availability</p><h2>{statusLabel}</h2></div>
        <p>{doctor}{status?.updated_at && <> · Updated {dateTime.format(new Date(status.updated_at))} IST</>}</p>
      </section>}
      {admin && !showDirectory && <section className="patient-status" id="availability" aria-label="Doctor availability">
        <div><p className="eyebrow">Live availability</p><h2>{statusLabel}</h2></div>
        <div className="actions">
          <button className="primary" disabled={busy || status?.available === true} onClick={() => run(() => supabase.rpc('set_clinic_availability', { p_available: true }), 'Availability updated.')}>I am available</button>
          <button disabled={busy || status?.available === false} onClick={() => run(() => supabase.rpc('set_clinic_availability', { p_available: false }), 'Availability updated.')}>I am unavailable</button>
        </div>
      </section>}
      {!showDirectory && <ClinicNotices key={userId} doctor={admin} userId={userId} revision={revision} />}
      {showDirectory && <section className="panel" id="patients">
        <div className="portal-heading"><h2>Patient accounts</h2><button onClick={() => startPatientBooking()}>Book for a patient</button></div>
        <label>Find an account<input type="search" value={patientSearch}
          onChange={(event) => setPatientSearch(event.target.value)} placeholder="Name or email" /></label>
        {directoryError ? <p role="alert">Could not load the patient list. <button onClick={() => setRevision(revision + 1)}>Retry</button></p>
          : !directory ? <p>Loading patients…</p>
          : <ul className="schedule-list">{directory.filter((patient) =>
            [patient.patient_name, patient.email].some((value) => value?.toLowerCase().includes(patientSearch.trim().toLowerCase())),
          ).map((patient) => <li key={patient.patient_id}>
            <div><strong>{patient.patient_name}</strong><p>{patient.visit_count} {Number(patient.visit_count) === 1 ? 'booking' : 'bookings'}</p></div>
            <div className="actions">
              <Link className="button" to={`/doctor?patient=${patient.patient_id}`}>View profile</Link>
              <button onClick={() => startPatientBooking(patient)}>Book appointment</button>
            </div>
          </li>)}</ul>}
        {directory?.length === 0 && <p>Patient profiles appear here after signup.</p>}
      </section>}
      {(!admin || (showDirectory && doctorBooking)) && <div className="portal-grid">
        <section className="panel" id="booking">
          <h2>{admin ? 'Book for a patient' : editing ? 'Reschedule appointment' : 'Book an appointment'}</h2>
          {editing && <p>Current time · {dateTime.format(new Date(editing.starts_at))}</p>}
          <form onSubmit={save}>
            {admin && <label>Patient email
              <input type="email" required value={patientEmail} onChange={(event) => setPatientEmail(event.target.value)} />
              <small>Use the email the patient has already signed in with.</small>
            </label>}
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
              <label>Patient name<input required maxLength={100} value={name} onChange={(event) => setName(event.target.value)} /></label>
              <div className="patient-demographics">
                <label>Patient age (years)<input required type="number" min={0} max={120} step={1}
                  value={patientAge} onChange={(event) => setPatientAge(event.target.value)} /></label>
                <label>Patient gender<select required value={patientGender} onChange={(event) => setPatientGender(event.target.value)}>
                  <option value="">Select gender</option>
                  {genderOptions.map((gender) => <option key={gender}>{gender}</option>)}
                </select></label>
              </div>
              <label>Reason for visit<textarea required maxLength={300} rows={3} value={reason} onChange={(event) => setReason(event.target.value)} /></label>
            </>}
            <div className="actions">
              <button className="primary" disabled={busy || !slot}>{editing ? 'Save new time' : 'Confirm appointment'}</button>
              {editing && <button type="button" onClick={() => setEditing(null)}>Keep current time</button>}
              {admin && <button type="button" onClick={() => setDoctorBooking(false)}>Close booking form</button>}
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

      {!showDirectory && <section className="panel" id="appointments">
        <h2>{admin ? 'Clinic schedule' : 'My appointments'}</h2>
        {listError ? <p role="alert">{listError} <button onClick={() => setRevision(revision + 1)}>Retry</button></p>
          : !appointments ? <p>Loading appointments…</p>
          : admin ? <div className="schedule-groups">{scheduleGroups.map(([title, bookings, empty]) => (
            <section key={title}>
              <h3>{title}</h3>
              {bookings.length ? <ul className="schedule-list">{bookings.map((booking) => (
                <li key={booking.id}>
                  <div><strong>{booking.patient_name}</strong>{patientDetails(booking) && <p>{patientDetails(booking)}</p>}<p>{booking.reason}</p></div>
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
              {patientDetails(appointment) && <p>{patientDetails(appointment)}</p>}
              <p>{appointment.reason}</p>
              {!appointment.cancelled_at && new Date(appointment.starts_at) > new Date() && appointment.patient_id === userId && <div className="actions">
                <button disabled={busy} onClick={() => reschedule(appointment)}>Reschedule</button>
                <button disabled={busy} onClick={async () => {
                  if (!window.confirm('Cancel this appointment?')) return
                  const cancelled = await run(() => supabase.rpc('cancel_clinic_appointment', { p_id: appointment.id }), 'Appointment cancelled.')
                  if (cancelled && editing?.id === appointment.id) setEditing(null)
                }}>Cancel booking</button>

      </div>}
            </li>
          ))}</ul>}
      </section>}
      </>}
      {accountSettings && user.email_confirmed_at && <section className="panel account-settings" aria-label="Password">
        <h2>Password</h2>
        <button type="button" disabled={busy} onClick={requestPasswordCode}>
          {verificationSent ? 'Send a new email code' : 'Email me a code to change my password'}
        </button>
        {verificationSent && <form onSubmit={async (event) => {
          event.preventDefault()
          if (newPassword !== confirmationPassword) {
            setPasswordFeedback({ error: true, text: 'The passwords do not match.' })
            return
          }
          setBusy(true)
          setPasswordFeedback(null)
          try {
            const { error } = await supabase.auth.updateUser({ password: newPassword, nonce: verificationCode.trim() })
            if (error) throw error
            setNewPassword('')
            setConfirmationPassword('')
            setShowPassword(false)
            setVerificationSent(false)
            setVerificationCode('')
            setPasswordFeedback({ error: false, text: 'Password saved.' })
          } catch (failure) {
            setPasswordFeedback({ error: true, text: failure.message || 'Could not save the password.' })
          } finally {
            setBusy(false)
          }
        }}>
          <label>Email verification code
            <input type="text" inputMode="numeric" autoComplete="one-time-code" required pattern="[0-9]{6,10}" maxLength={10}
              value={verificationCode} onChange={(event) => setVerificationCode(event.target.value)} />
          </label>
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
        </form>}
        {passwordFeedback && <p role={passwordFeedback.error ? 'alert' : 'status'}
          className={passwordFeedback.error ? 'feedback error' : 'feedback'}>{passwordFeedback.text}</p>}
      </section>}
    </main>
  )
}
