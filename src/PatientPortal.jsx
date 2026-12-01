import { useEffect, useState } from 'react'
import { Link, useLocation, useSearchParams } from 'react-router-dom'
import { supabase } from './clinicClient'
import { doctor, maps } from './clinicDetails'
import ClinicNotices from './ClinicNotices'
import { clinicAlertsEnabled, removeClinicPush } from './clinicPush'
import BookingAlertsPrompt from './BookingAlertsPrompt'
import PortalDrawer from './PortalDrawer'
import DoctorHelp from './DoctorHelp'
import PatientHelp from './PatientHelp'
import { ClinicHours, ClinicSchedule } from './ClinicSchedule'
import { downloadFile, visitLabel } from './clinicFormatting'
import ClinicRecords, { AccountDetails, VisitFeedback } from './ClinicRecords'
import { ClinicInventory, ClinicReports } from './ClinicFinance'
import AppointmentCode from './AppointmentCode'
import DoctorFrame, { DoctorIcon } from './DoctorFrame'
import DoctorDashboard, { DashboardWorklist, DoctorDashboardHeader } from './DoctorDashboard'
import { useDoctorDashboardDetails } from './useDoctorDashboardDetails'
import { DoctorAccountAccess, PatientOverview } from './PortalOverview'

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

function PatientLinks({ close, verified }) {
  return <>
    <Link to="/portal" onClick={close}>Dashboard</Link>
    <Link to="/portal#booking" onClick={close}>Book appointment</Link>
    <Link to="/portal#appointments" onClick={close}>My appointments</Link>
    <Link to="/portal?view=records" onClick={close}>Records and billing</Link>
    <Link to="/portal?view=records&action=prescription" onClick={close}>Prescriptions</Link>
    <Link to="/portal?view=records&action=treatment" onClick={close}>Treatment plans</Link>
    <Link to="/portal?view=records&action=billing" onClick={close}>Bills &amp; payments</Link>
    {verified && <Link to="/portal?view=settings" onClick={close}>Profile and account settings</Link>}
    <Link to="/portal?view=notifications#notifications" onClick={close}>Notifications</Link>
    <Link to="/portal?view=help" onClick={close}>Help and instructions</Link>
  </>
}

export default function PatientPortal({ user, admin = false }) {
  const [unread, setUnread] = useState(0)
  const [askBookingAlerts, setAskBookingAlerts] = useState(false)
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
  const [visitFilter, setVisitFilter] = useState('upcoming')
  const [visitPage, setVisitPage] = useState(0)
  const [feedback, setFeedback] = useState([])
  const [newPassword, setNewPassword] = useState('')
  const [confirmationPassword, setConfirmationPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [passwordFeedback, setPasswordFeedback] = useState(null)
  const [params] = useSearchParams()
  const { hash } = useLocation()
  const view = params.get('view') ?? (admin ? { '#appointments': 'appointments', '#notifications': 'notifications', '#availability': 'hours' }[hash] : null)
  const accountSettings = view === 'settings'
  const showRecords = view === 'records'
  const patientHelp = !admin && view === 'help'
  const patientNotices = !admin && view === 'notifications'
  const managementView = admin && ['hours', 'reports', 'inventory', 'notifications', 'followups', 'balances', 'help'].includes(view)
  const showDirectory = admin && view === 'patients'
  const showAppointments = admin && view === 'appointments'
  const dashboardHome = admin && !view && !params.get('patient')
  const bookFromLink = showAppointments && params.get('book') === '1'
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
  const [linkedPatients, setLinkedPatients] = useState([])
  const [bookingChart, setBookingChart] = useState('')
  const userId = user.id
  const [bookingStep, setBookingStep] = useState(0)
  const guidedBooking = !admin && !editing
  const basePath = admin ? '/doctor' : '/portal'
  const needsProfile = !admin && profile !== undefined && profile?.age == null
  const focusedPage = accountSettings || needsProfile || (admin && patientId)
  const dashboardDetails = useDoctorDashboardDetails(admin && (dashboardHome || ['balances', 'followups'].includes(view)), revision)
  const retry = () => setRevision((value) => value + 1)
  const bookingOpen = doctorBooking || bookFromLink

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
      const { data, error } = await supabase.rpc('clinic_live_availability').single()
      if (active) setStatus(error ? { failed: true } : data)
    }
    load()
    const timer = setInterval(load, 20000)
    return () => { active = false; clearInterval(timer) }
  }, [revision])

  useEffect(() => {
    if (!supabase || (admin && !bookingOpen)) return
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
  }, [admin, bookingOpen, day, revision])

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
    supabase.from('clinic_appointments').select('id,starts_at,patient_name,patient_age,patient_gender,reason,cancelled_at,visit_status')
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
      const rows = []
      let failure = null
      for (let offset = 0; active; offset += 250) {
        const query = supabase.from('clinic_appointments')
          .select('id,patient_id,patient_name,patient_age,patient_gender,reason,starts_at,cancelled_at,visit_status,requested_start,chart_id')
          .order('starts_at', { ascending: false }).order('id').range(offset, offset + 249)
        const list = await (admin ? query : query.eq('patient_id', userId))
        if (list.error) { failure = list.error; break }
        rows.push(...list.data)
        if (list.data.length < 250) break
      }
      if (!active) return
      setAppointments(rows)
      setListError(failure ? 'Could not load appointments. Please try again.' : '')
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

  useEffect(() => {
    if (admin) return
    let active = true
    supabase.from('clinic_feedback').select('appointment_id').then(({ data }) => {
      if (active && data) setFeedback(data.map((item) => item.appointment_id))
    })
    return () => { active = false }
  }, [admin, userId, revision])

  useEffect(() => {
    if (admin) return
    let active = true
    supabase.from('clinic_patients').select('id,name').eq('account_id', userId).order('name')
      .then(({ data }) => { if (active && data) setLinkedPatients(data) })
    return () => { active = false }
  }, [admin, userId, revision])

  function signOut() {
    if (!window.confirm('Sign out of the clinic portal?')) return
    return run(async () => {
      await removeClinicPush().catch(() => {})
      return supabase.auth.signOut()
    }, '')
  }

  function exportAccount() {
    return run(async () => {
      const { data, error: failure } = await supabase.from('clinic_account_details').select('*').eq('user_id', userId).maybeSingle()
      if (failure) return { error: failure }
      downloadFile('clinic-account.json', new Blob([JSON.stringify({
        email: user.email, profile, details: data, appointments,
      }, null, 2)], { type: 'application/json' }))
      return { error: null }
    }, 'Account export downloaded.')
  }

  async function save(event) {
    event.preventDefault()
    const params = editing
      ? { p_starts_at: slot, p_appointment_id: editing.id }
      : { p_starts_at: slot, p_patient_name: name, p_reason: reason,
        p_patient_age: patientAge === '' ? null : Number(patientAge), p_patient_gender: patientGender }
    const confirmedTime = dateTime.format(new Date(slot))
    const confirmation = editing ? `Change requested for ${confirmedTime} IST. Your current time stays booked until approval.`
      : admin ? `Appointment confirmed for ${confirmedTime} IST.` : `Appointment requested for ${confirmedTime} IST. Check back for confirmation.`
    const saveBooking = admin
      ? () => supabase.rpc('book_for_clinic_patient_with_details', { ...params, p_email: patientEmail })
      : () => !editing && bookingChart ? supabase.rpc('book_clinic_linked_patient', {
        p_chart: bookingChart, p_starts_at: slot, p_patient_age: params.p_patient_age,
        p_patient_gender: patientGender, p_reason: reason,
      }) : supabase.rpc('save_clinic_appointment_with_details', params)
    if (await run(saveBooking, confirmation)) {
      if (!admin && !editing && !clinicAlertsEnabled(userId)) setAskBookingAlerts(true)
      setEditing(null)
      setName('')
      setPatientAge('')
      setPatientGender('')
      setReason('')
      setSlot('')
      setDoctorBooking(false)
      setPatientEmail('')
      setBookingChart('')
      setBookingStep(0)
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
    : status?.available === false ? 'Unavailable now'
      : status?.failed ? 'Availability could not be loaded' : 'Checking availability…'
  const now = Date.now()
  const isUpcoming = (appointment) =>
    ['pending', 'confirmed', 'arrived', 'waiting', 'in consultation'].includes(appointment.visit_status) &&
      (Date.parse(appointment.starts_at) > now || ['arrived', 'waiting', 'in consultation'].includes(appointment.visit_status))
  const nextVisit = admin ? null : appointments?.filter(isUpcoming).at(-1)
  const recentVisit = admin ? null : appointments?.find((visit) => visit.visit_status === 'completed')
  const noticeAppointment = !admin && params.get('appointment')
  const matchingVisits = admin ? [] : (appointments || []).filter((visit) => noticeAppointment ? visit.id === noticeAppointment : visitFilter === 'all' ||
    (visitFilter === 'upcoming' ? isUpcoming(visit) : visitFilter === visit.visit_status))
  const currentVisitPage = Math.min(visitPage, Math.max(0, Math.ceil(matchingVisits.length / 15) - 1))
  const statusClass = status?.available === true ? ' is-available' : status?.available === false ? ' is-unavailable' : ''

  const content = (
    <main className={`${admin ? 'doctor-content' : 'wrap patient-content'} portal-main${focusedPage ? ' portal-main-focused' : ''}`}>
      <header className={`portal-heading${dashboardHome ? ' doctor-dashboard-header' : ''}`}>
        {dashboardHome ? <DoctorDashboardHeader status={status} displayName={profile?.display_name || doctor} run={run} busy={busy} />
          : <div><h1>{accountSettings ? 'Account settings' : selectedPatient ? 'Patient profile'
          : showDirectory ? 'Patient accounts' : needsProfile ? 'Complete your account profile'
          : patientHelp ? 'Help and instructions' : patientNotices ? 'Notifications'
          : showRecords ? ({ consultation: 'Consultations', prescription: 'Prescriptions', treatment: 'Treatment plans',
            dental: 'Dental chart', invoice: 'Create invoice', billing: 'Patient billing', new: 'Add New Patient' }[params.get('action')] || 'Patient management')
          : showAppointments ? 'Appointments' : managementView ? ({ hours: 'Clinic settings', reports: 'Reports & analytics',
            inventory: 'Inventory', notifications: 'Notifications', followups: 'Follow-ups', balances: 'Billing & payments', help: 'How to use' }[view])
          : admin ? 'Doctor workspace' : 'Appointment booking'}</h1></div>}
        <div className="actions">
          {!needsProfile && <Link to={`${basePath}?view=notifications#notifications`} className="button doctor-notification-button"
            aria-label={unread ? `Notifications, ${unread}${unread === 50 ? "+" : ""} unread` : "Notifications"}><DoctorIcon name="bell" />
            {unread > 0 && <span aria-hidden="true">{unread}{unread === 50 ? "+" : ""}</span>}</Link>}
          {accountSettings ? <Link className="button" to={basePath}>Back to {admin ? 'dashboard' : 'appointments'}</Link>
            : null}
          <PortalDrawer label={admin ? 'Doctor profile menu' : 'Patient account menu'} title="Your account" marker={admin ? 'Profile' : 'Account'}>
            {(close) => <div className="drawer-nav account-drawer-links">
              {user.email_confirmed_at && !accountSettings && !needsProfile &&
                <Link to={`${basePath}?view=settings`} onClick={close}>Account settings</Link>}
              {!needsProfile && <Link to={admin ? '/doctor?view=notifications#notifications' : '/portal?view=notifications#notifications'} onClick={close}>Notifications</Link>}
              {!needsProfile && <Link to={`${basePath}?view=help`} onClick={close}>Help and user guide</Link>}
              <button type="button" disabled={busy} onClick={() => { close(); signOut() }}>Sign out</button>
            </div>}
          </PortalDrawer>
        </div>
      </header>
      {!admin && !needsProfile && <div className="patient-navigation">
        <nav className="portal-nav patient-desktop-nav" aria-label="Patient portal"><PatientLinks verified={Boolean(user.email_confirmed_at)} /></nav>
        <PortalDrawer className="patient-mobile-trigger" label="Open patient navigation" title="Patient navigation" marker="Portal menu">
          {(close) => <>
            <nav className="drawer-nav" aria-label="Patient portal"><PatientLinks close={close} verified={Boolean(user.email_confirmed_at)} /></nav>
            <div className="drawer-footer"><button type="button" disabled={busy} onClick={() => { close(); signOut() }}>Sign out</button></div>
          </>}
        </PortalDrawer>
      </div>}
      {(notice || error) && <div className="portal-feedback">
        {notice && <p className="feedback" role="status">{notice}</p>}
        {error && <p className="feedback error" role="alert">{error}</p>}
      </div>}
      {((admin && view !== 'notifications') || (!admin && (accountSettings || showRecords || patientHelp))) &&
        <ClinicNotices onUnread={setUnread} hidden doctor={admin} userId={userId} revision={revision} />}
      {askBookingAlerts && <BookingAlertsPrompt userId={userId} onClose={() => setAskBookingAlerts(false)} />}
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
          {!admin && !needsProfile && <button disabled={busy || !appointments || Boolean(listError)} onClick={exportAccount}>
            Download account and appointment data
          </button>}
        </section>
      ) : patientHelp ? <PatientHelp /> : patientNotices ? <ClinicNotices onUnread={setUnread} userId={userId} revision={revision} />
        : dashboardHome ? <DoctorDashboard appointments={appointments} listError={listError} response={dashboardDetails}
        run={run} busy={busy} retry={retry} />
        : showRecords ? <ClinicRecords key={view} admin={admin} userId={userId} accounts={directory} run={run} busy={busy} revision={revision} />
        : managementView ? <>
          {view === 'hours' && <><DoctorAccountAccess run={run} busy={busy} revision={revision} />
            <ClinicHours admin run={run} busy={busy} revision={revision} /></>}
          {view === 'reports' && <ClinicReports run={run} busy={busy} revision={revision} />}
          {view === 'inventory' && <ClinicInventory run={run} busy={busy} revision={revision} />}
          {view === 'help' && <DoctorHelp />}
          {view === 'notifications' && <ClinicNotices onUnread={setUnread} key={userId} doctor userId={userId} revision={revision} />}
          {['followups', 'balances'].includes(view) && <DashboardWorklist key={view + params.get('filter')} view={view}
            filter={params.get('filter') || ''} response={dashboardDetails} retry={retry} />}
        </> : admin && patientId ? (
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
                  <p>{visitLabel(visit)}</p>
                </li>)}
              </ul>}
            </>}
        </section>
      ) : <>
      {!admin && <PatientOverview userId={userId} name={profile?.display_name} nextVisit={appointments ? nextVisit || null : undefined}
        recentVisit={recentVisit} revision={revision} listError={listError} />}
      {!admin && <section className={`patient-status${statusClass}`} aria-live="polite">
        <div><p className="eyebrow">Doctor availability</p><h2>{statusLabel}</h2></div>
        <p>{doctor}</p>
      </section>}
      {admin && !showDirectory && !showAppointments && <section className="patient-status" id="availability" aria-label="Doctor availability">
        <div><p className="eyebrow">Live availability</p><h2>{statusLabel}</h2>
          <p>{status?.away_until ? `Marked away until ${time.format(new Date(status.away_until))} IST. Clear it when you return.`
            : 'Availability follows clinic hours, breaks and closures automatically.'}</p>
        </div>
        <div className="actions">
          {status?.away_until ?
            <button className="primary" disabled={busy} onClick={() => run(() => supabase.rpc('set_clinic_availability', { p_available: true }), 'Automatic availability resumed.')}>I’m back</button>
            : <button disabled={busy || !status?.can_step_away} onClick={() => run(() => supabase.rpc('set_clinic_availability', { p_available: false }), 'Marked temporarily unavailable.')}>Step away</button>}
        </div>
      </section>}
      {!admin && <ClinicNotices onUnread={setUnread} key={userId} doctor={admin} userId={userId} revision={revision} />}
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
      {showAppointments && !bookingOpen && <div className="actions">
        <Link className="button primary" to="/doctor?view=appointments&book=1#booking">Book appointment</Link>
        <Link to="/doctor?view=patients">Patient accounts</Link>
      </div>}
      {(!admin || ((showDirectory || showAppointments) && bookingOpen)) && <div className="portal-grid">
        <section className="panel" id="booking">
          <h2>{admin ? 'Book for a patient' : editing ? 'Request a new time' : 'Book an appointment'}</h2>
          {admin && <p><Link to="/doctor?view=records&action=walkin">Register a walk-in from a patient chart</Link></p>}
          {editing && <p>Current time · {dateTime.format(new Date(editing.starts_at))}</p>}
          {guidedBooking && <div className="booking-progress">
            <span>Step {bookingStep + 1} of 6</span>
            <progress value={bookingStep + 1} max={6} aria-label="Booking progress" />
            <strong aria-live="polite">{['Choose a date', 'Choose a time', 'Who is coming?', 'Patient details', 'Reason for visit', 'Review your request'][bookingStep]}</strong>
          </div>}
          <form onSubmit={(event) => {
            if (guidedBooking && bookingStep < 5) {
              event.preventDefault()
              if (bookingStep !== 1 || slot) setBookingStep(bookingStep + 1)
            } else save(event)
          }}>
            {admin && <label>Patient email
              <input type="email" required value={patientEmail} onChange={(event) => setPatientEmail(event.target.value)} />
              <small>Use the email the patient has already signed in with.</small>
            </label>}
            {(!guidedBooking || bookingStep === 0) && <label>Appointment date
              <input type="date" required value={day} min={dateKey(new Date())}
                max={dateKey(new Date(Date.now() + 30 * 86400000))}
                onChange={(event) => { setDay(event.target.value); setSlots(null); setSlot(''); setSlotError('') }} />
            </label>}
            {(!guidedBooking || bookingStep === 1) && <fieldset><legend>Available times (IST)</legend>
              {slotError ? <p role="alert">{slotError} <button type="button" onClick={() => setRevision(revision + 1)}>Retry</button></p>
                : !slots ? <p>Loading times…</p>
                : !slots.length ? <p>No times available. Choose another date.</p>
                : <div className="slots">{slots.map(({ starts_at }) => (
                  <label className="slot" key={starts_at}>
                    <input type="radio" name="slot" checked={slot === starts_at} onChange={() => setSlot(starts_at)} />
                    <span>{time.format(new Date(starts_at))}</span>
                  </label>
                ))}</div>}
            </fieldset>}
            {!editing && <>
              {!admin && (!guidedBooking || bookingStep === 2) && <label>Person receiving care
                <select value={bookingChart} onChange={(event) => setBookingChart(event.target.value)}>
                  <option value="">Enter patient details</option>
                  {linkedPatients.map((patient) => <option key={patient.id} value={patient.id}>{patient.name}</option>)}
                </select>
              </label>}
              {(!guidedBooking || bookingStep === 3) && !bookingChart && <label>Patient name<input required maxLength={100} value={name} onChange={(event) => setName(event.target.value)} /></label>}
              {(!guidedBooking || bookingStep === 3) && <div className="patient-demographics">
                <label>Patient age (years)<input required type="number" min={0} max={120} step={1}
                  value={patientAge} onChange={(event) => setPatientAge(event.target.value)} /></label>
                <label>Patient gender<select required value={patientGender} onChange={(event) => setPatientGender(event.target.value)}>
                  <option value="">Select gender</option>
                  {genderOptions.map((gender) => <option key={gender}>{gender}</option>)}
                </select></label>
              </div>}
              {(!guidedBooking || bookingStep === 4) && <label>Reason for visit<textarea required maxLength={300} rows={3} value={reason} onChange={(event) => setReason(event.target.value)} /></label>}
            </>}
            {guidedBooking && bookingStep === 5 && <dl className="booking-review">
              <div><dt>Appointment</dt><dd>{slot ? `${dateTime.format(new Date(slot))} IST` : 'This time is no longer available.'}{' '}
                <button type="button" onClick={() => setBookingStep(1)}>Change time</button></dd></div>
              <div><dt>Patient</dt><dd>{linkedPatients.find((item) => item.id === bookingChart)?.name || name}</dd></div>
              <div><dt>Reason</dt><dd>{reason}</dd></div>
              <div><dt>After submission</dt><dd>The doctor will review your request before confirming.</dd></div>
            </dl>}
            <div className="actions">
              {guidedBooking && bookingStep > 0 && <button type="button" onClick={() => setBookingStep(bookingStep - 1)}>Back</button>}
              {guidedBooking && bookingStep < 5 ? <button className="primary" disabled={busy || (bookingStep === 1 && !slot)}>Continue</button>
                : <button className="primary" disabled={busy || !slot}>{editing ? 'Request new time' : admin ? 'Confirm appointment' : 'Request appointment'}</button>}
              {editing && <button type="button" onClick={() => setEditing(null)}>Keep current time</button>}
              {admin && (bookFromLink ? <Link className="button" to="/doctor?view=appointments">Close booking form</Link>
                : <button type="button" onClick={() => setDoctorBooking(false)}>Close booking form</button>)}
            </div>
          </form>
        </section>
        <aside className="panel portal-details">
          <p className="eyebrow">Clinic information</p>
          <h2>{doctor}</h2>
          <ClinicHours revision={revision} />
          <a href={maps} target="_blank" rel="noreferrer">Get directions ↗</a>
        </aside>
      </div>}

      {!showDirectory && <section className="panel" id="appointments">
        <h2>{admin ? 'Clinic schedule' : 'My appointments'}</h2>
        {noticeAppointment && <Link to="/portal#appointments">Back to my appointments</Link>}
        {!admin && !noticeAppointment && <label>Show appointments<select value={visitFilter} onChange={(event) => {
          setVisitFilter(event.target.value); setVisitPage(0)
        }}><option value="upcoming">Upcoming and in clinic</option><option value="pending">Pending approval</option>
          <option value="confirmed">Confirmed</option><option value="completed">Completed</option>
          <option value="cancelled">Cancelled</option><option value="rejected">Rejected</option><option value="no-show">No-show</option>
          <option value="all">All appointments</option>
        </select></label>}
        {listError ? <p role="alert">{listError} <button onClick={() => setRevision(revision + 1)}>Retry</button></p>
          : !appointments ? <p>Loading appointments…</p>
          : admin ? <ClinicSchedule key={`${params.get('filter')}-${params.get('appointment')}-${params.get('range')}`} appointments={appointments}
            patients={directory} busy={busy} run={run} initialFilter={params.get('filter') || ''}
            appointmentId={params.get('appointment')} allDates={params.get('range') === 'all'} />
          : !matchingVisits.length ? <p>No appointments in this view.</p>
          : <ul className="appointments">{matchingVisits.slice(currentVisitPage * 15, (currentVisitPage + 1) * 15).map((appointment) => (
            <li key={appointment.id}>
              <strong>{dateTime.format(new Date(appointment.starts_at))}</strong>
              <p>{appointment.patient_name} · {visitLabel(appointment)}</p>
              {patientDetails(appointment) && <p>{patientDetails(appointment)}</p>}
              <p>{appointment.reason}</p>
              <small>Appointment ID {appointment.id}</small>
              {isUpcoming(appointment) && <AppointmentCode appointmentId={appointment.id} />}
              {appointment.requested_start && <p>Change requested · {dateTime.format(new Date(appointment.requested_start))} IST</p>}
              {appointment.visit_status === 'completed' && (feedback.includes(appointment.id)
                ? <p>Feedback received.</p> : <VisitFeedback appointment={appointment} run={run} busy={busy} />)}
              {['confirmed', 'pending'].includes(appointment.visit_status) && Date.parse(appointment.starts_at) > Date.now() && appointment.patient_id === userId && <div className="actions">
                <button disabled={busy} onClick={() => reschedule(appointment)}>Request reschedule</button>
                <button disabled={busy} onClick={async () => {
                  if (!window.confirm('Cancel this appointment?')) return
                  const cancelled = await run(() => supabase.rpc('cancel_clinic_appointment', { p_id: appointment.id }), 'Appointment cancelled.')
                  if (cancelled && editing?.id === appointment.id) setEditing(null)
                }}>Cancel booking</button>

              </div>}
            </li>
          ))}</ul>}
        {!admin && matchingVisits.length > 15 && <div className="actions">
          <button disabled={!currentVisitPage} onClick={() => setVisitPage(currentVisitPage - 1)}>Previous appointments</button>
          <button disabled={(currentVisitPage + 1) * 15 >= matchingVisits.length} onClick={() => setVisitPage(currentVisitPage + 1)}>Next appointments</button>
        </div>}
      </section>}
      </>}
      {accountSettings && !admin && profile?.age != null && <AccountDetails key={userId} userId={userId} run={run} busy={busy} revision={revision} />}
      {selectedId && !accountSettings && <AccountDetails key={selectedId} userId={selectedId} readOnly revision={revision} />}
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
  return admin ? <DoctorFrame onSignOut={signOut} busy={busy}>{content}</DoctorFrame> : content
}
