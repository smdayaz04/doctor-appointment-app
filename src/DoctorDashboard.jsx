import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { supabase } from './clinicClient'
import { clinicDay, visitLabel } from './clinicFormatting'
import { DoctorIcon } from './DoctorFrame'

const zone = 'Asia/Kolkata'
const visitTime = new Intl.DateTimeFormat('en-IN', { timeZone: zone, timeStyle: 'short' })
const clinicDate = new Intl.DateTimeFormat('en-IN', { timeZone: zone, dateStyle: 'full' })
const shortDay = new Intl.DateTimeFormat('en-IN', { timeZone: zone, weekday: 'short' })
const clinicHour = new Intl.DateTimeFormat('en-GB', { timeZone: zone, hour: '2-digit' })
const money = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 2 })
const rupees = (amount) => money.format(Number(amount) / 100)
const recordsUrl = '/doctor?view=records'
const appointmentsUrl = '/doctor?view=appointments'
const queueStates = new Set(['arrived', 'waiting'])
const endedStates = new Set(['cancelled', 'rejected', 'no-show', 'completed'])
const quickActions = [
  ['plus', 'Add New Patient', `${recordsUrl}&action=new`],
  ['calendar', 'Book Appointment', `${appointmentsUrl}&book=1#booking`],
  ['people', 'Start Consultation', `${recordsUrl}&action=consultation`],
  ['chart', 'Create Prescription', `${recordsUrl}&action=prescription`],
  ['wallet', 'Create Invoice', `${recordsUrl}&action=invoice`],
]

export function DoctorDashboardHeader({ status, displayName, run, busy }) {
  const now = new Date()
  const hour = Number(clinicHour.format(now))
  const greeting = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening'
  const label = status?.away_until ? 'Temporarily unavailable' : status?.available ? 'Open'
    : status?.failed ? 'Status unavailable' : status ? 'Closed' : 'Checking status'
  return <div className="dashboard-greeting">
    <p>{clinicDate.format(now)} · India Standard Time</p>
    <h1>{greeting}, {displayName}</h1>
    <div className="dashboard-availability">
      <span className="dashboard-clinic-status" data-open={Boolean(status?.available)}><i aria-hidden="true" />{label}</span>
      {status?.can_step_away && <button disabled={busy} onClick={() => run(
        () => supabase.rpc('set_clinic_availability', { p_available: Boolean(status.away_until) }),
        status.away_until ? 'Automatic availability resumed.' : 'Marked temporarily unavailable.',
      )}>{status.away_until ? 'I’m back' : 'Step away'}</button>}
    </div>
  </div>
}

function DashboardPanel({ title, id, link, linkText, children, className = '' }) {
  return <section className={`dashboard-panel ${className}`} aria-labelledby={id}>
    <div className="dashboard-panel-heading"><h2 id={id}>{title}</h2>{link && <Link to={link}>{linkText} <DoctorIcon name="arrow" /></Link>}</div>
    {children}
  </section>
}

function LoadingRows() {
  return <div className="dashboard-loading" role="status" aria-label="Loading clinic information"><span /><span /><span /></div>
}

function Empty({ children }) {
  return <p className="dashboard-empty">{children}</p>
}

function visitPath(visit, action = '') {
  const subject = visit.chart_id ? `chart=${visit.chart_id}` : `visit=${visit.id}`
  return `${recordsUrl}&${subject}${action ? `&action=${action}` : ''}`
}

function VisitBadge({ visit }) {
  const labels = { pending: 'Pending approval', arrived: 'Arrived', rejected: 'Rejected' }
  return <span className="dashboard-visit-badge" data-status={visit.visit_status}>{labels[visit.visit_status] || visitLabel(visit)}</span>
}

function VisitButton({ visit, run, busy, queue = false }) {
  const navigate = useNavigate()
  const transitions = { confirmed: ['arrived', 'Mark arrived'], arrived: ['in consultation', 'Start consultation'],
    waiting: ['in consultation', 'Start consultation'], 'in consultation': ['completed', 'Complete visit'],
    pending: ['confirmed', 'Approve'] }
  if (!transitions[visit.visit_status]) return <Link to={visitPath(visit)}>View patient</Link>
  if (!queue && visit.visit_status === 'in consultation') return <Link to={visitPath(visit, 'consultation')}>Continue consultation</Link>
  const [action, label] = transitions[visit.visit_status]
  return <button disabled={busy} className={queue ? 'primary' : undefined} onClick={async () => {
    if (action === 'confirmed' && !window.confirm(`Approve the appointment for ${visit.patient_name}?`)) return
    const success = await run(() => supabase.rpc('manage_clinic_visit', { p_id: visit.id, p_action: action }),
      action === 'confirmed' ? 'Appointment approved.' : 'Visit status updated.')
    if (success && action === 'in consultation') navigate(visitPath(visit, 'consultation'))
  }}>{label}</button>
}

function FollowupRows({ items }) {
  return items.length ? <ul className="dashboard-list">{items.map((item) => <li key={item.id}>
    <div><strong>{item.name}</strong><p>{item.title} · {clinicDate.format(new Date(`${item.day}T12:00:00Z`))}</p></div>
    <div className="dashboard-row-actions">
      <Link to={`${recordsUrl}&chart=${item.patient_id}`}>View history</Link>
      <Link to={`${recordsUrl}&chart=${item.patient_id}&action=book#chart-booking`}>Book next visit</Link>
    </div>
  </li>)}</ul> : <Empty>No follow-ups in this period.</Empty>
}

export function DashboardWorklist({ view, filter, response, retry }) {
  const isFollowups = view === 'followups'
  const today = clinicDay()
  const [page, setPage] = useState(0)
  const rows = (isFollowups ? response?.data?.followups : response?.data?.balances) || []
  const matching = isFollowups ? rows.filter((item) => filter === 'completed' ? Boolean(item.done_at)
    : !item.done_at && (!filter || (filter === 'today' && item.day === today)
      || (filter === 'overdue' && item.day < today) || (filter === 'upcoming' && item.day > today))) : rows
  const currentPage = Math.min(page, Math.max(0, Math.ceil(matching.length / 20) - 1))
  const shown = matching.slice(currentPage * 20, currentPage * 20 + 20)
  return <DashboardPanel title={isFollowups ? 'Follow-up list' : 'Outstanding invoices'} id="dashboard-worklist">
    {isFollowups ? <div className="actions">{[['', 'All'], ['today', 'Due today'], ['overdue', 'Overdue'],
      ['upcoming', 'Next 14 days'], ['completed', 'Completed']].map(([value, label]) => <Link className="button" aria-current={value === filter ? 'page' : undefined}
      key={label} to={`/doctor?view=followups${value ? `&filter=${value}` : ''}`}>{label}</Link>)}</div>
      : <Link className="button" to={`${recordsUrl}&action=invoice`}>Create invoice</Link>}
    {!response ? <LoadingRows /> : response.error ? <LoadError retry={retry} />
      : isFollowups ? <FollowupRows items={shown} /> : shown.length ? <ul className="dashboard-list">{shown.map((item) => <li key={item.id}>
        <div><strong>{item.name}</strong><p>Balance {rupees(item.due)}</p></div>
        <Link to={`${recordsUrl}&chart=${item.patient_id}&action=billing`}>Open billing</Link></li>)}</ul>
        : <Empty>All invoices are settled.</Empty>}
    {matching.length > 20 && <div className="actions">
      <button disabled={!currentPage} onClick={() => setPage(currentPage - 1)}>Previous</button>
      <button disabled={(currentPage + 1) * 20 >= matching.length} onClick={() => setPage(currentPage + 1)}>Next</button>
    </div>}
  </DashboardPanel>
}

function LoadError({ retry }) {
  return <p className="dashboard-empty" role="alert">This information couldn’t be loaded. <button onClick={retry}>Try again</button></p>
}

export default function DoctorDashboard({ appointments, listError, response, run, busy, retry }) {
  const now = new Date()
  const today = clinicDay(now)
  const rows = appointments || []
  const byTime = (a, b) => Date.parse(a.starts_at) - Date.parse(b.starts_at)
  const todayRows = rows.filter((item) => clinicDay(new Date(item.starts_at)) === today).sort(byTime)
  const arrivals = response?.data?.arrivals
  const queue = rows.filter((item) => queueStates.has(item.visit_status)).sort((a, b) =>
    Date.parse(arrivals?.[a.id] || a.starts_at) - Date.parse(arrivals?.[b.id] || b.starts_at))
  const requests = rows.filter((item) => item.visit_status === 'pending' || item.requested_start).sort(byTime)
  const next = todayRows.find((visit) => visit.visit_status === 'confirmed' && Date.parse(visit.starts_at) >= now.getTime())
  const details = response?.data
  const hasAppointments = appointments && !listError
  const metrics = [
    ['calendar', 'Today’s appointments', hasAppointments ? todayRows.length : null, appointmentsUrl],
    ['chart', 'Pending requests', hasAppointments ? requests.length : null, `${appointmentsUrl}&filter=requests`],
    ['people', 'Patients waiting', hasAppointments ? queue.length : null, `${appointmentsUrl}&filter=queue`],
    ['check', 'Completed visits', hasAppointments ? todayRows.filter((visit) => visit.visit_status === 'completed').length : null, `${appointmentsUrl}&filter=completed`],
    ['clock', 'Follow-ups due', details?.due_today, '/doctor?view=followups&filter=today'],
    ['wallet', 'Outstanding payments', details?.unpaid, '/doctor?view=balances'],
  ]
  const week = Array.from({ length: 7 }, (_, index) => {
    const date = new Date(now.getTime() - (6 - index) * 86400000)
    const day = clinicDay(date)
    return { day, label: shortDay.format(date), count: rows.filter((item) =>
      !['cancelled', 'rejected'].includes(item.visit_status) && clinicDay(new Date(item.starts_at)) === day).length }
  })
  const max = Math.max(1, ...week.map((day) => day.count))
  return <div className="doctor-dashboard">
    <nav className="dashboard-quick-actions" aria-label="Quick actions">{quickActions.map(([icon, label, url], index) =>
      <Link key={label} to={url} className={index === 0 ? 'button primary' : 'button'}><DoctorIcon name={icon} />{label}</Link>)}</nav>
    <section className="dashboard-metrics" aria-label="Today’s clinic summary">{metrics.map(([icon, label, value, url]) =>
      <Link to={url} key={label}><span className="dashboard-metric-icon"><DoctorIcon name={icon} /></span>
        <strong>{value ?? <span className={!listError && !response?.error ? 'dashboard-placeholder' : undefined} aria-label="Unavailable">—</span>}</strong>
        <span>{label}</span><span className="dashboard-metric-arrow"><DoctorIcon name="arrow" /></span></Link>)}</section>

    <div className="dashboard-columns">
      <DashboardPanel title="Today’s schedule" id="doctor-today" link={`${appointmentsUrl}&range=all`} linkText="View all appointments" className="dashboard-schedule">
        {next && <div className="dashboard-next"><DoctorIcon name="calendar" /><span><strong>Next arrival</strong> {next.patient_name} · {visitTime.format(new Date(next.starts_at))}</span></div>}
        {listError ? <LoadError retry={retry} /> : !appointments ? <LoadingRows /> : todayRows.length ? <ul className="dashboard-schedule-list">
          {todayRows.slice(0, 12).map((visit) => <li key={visit.id}>
            <time dateTime={visit.starts_at}>{visitTime.format(new Date(visit.starts_at))}</time>
            <div className="dashboard-patient"><Link to={visitPath(visit)}>{visit.patient_name}</Link>
              <p>{visit.reason}</p>
              {(visit.chart_id || visit.patient_id) && <small title={visit.chart_id || visit.patient_id}>
                {visit.chart_id ? 'Patient ID' : 'Account ID'} · {visit.chart_id || visit.patient_id}</small>}
            </div>
            <VisitBadge visit={visit} />
            <div className="dashboard-row-actions">{!endedStates.has(visit.visit_status)
              ? <VisitButton visit={visit} run={run} busy={busy} /> : <Link to={visitPath(visit)}>View patient</Link>}</div>
          </li>)}</ul> : <Empty>No appointments are scheduled for today.</Empty>}
        {todayRows.length > 12 && <Link className="button" to={appointmentsUrl}>See all {todayRows.length} appointments today</Link>}
      </DashboardPanel>
      <DashboardPanel title="Patient queue" id="doctor-queue" link={`${appointmentsUrl}&filter=queue`} linkText="View queue">
        {listError ? <LoadError retry={retry} /> : !appointments ? <LoadingRows /> : queue.length ? <ul className="dashboard-list">
          {queue.slice(0, 5).map((visit) => {
            const arrival = details?.arrivals?.[visit.id]
            const minutes = arrival ? Math.max(0, Math.floor((now.getTime() - Date.parse(arrival)) / 60000)) : null
            return <li key={visit.id}><div><strong>{visit.patient_name}</strong>
              <p>{visitTime.format(new Date(visit.starts_at))}{minutes !== null && ` · Waiting ${minutes} min`}</p><VisitBadge visit={visit} /></div>
              <VisitButton visit={visit} run={run} busy={busy} queue /></li>
          })}</ul> : <Empty>No patients are waiting. Mark a patient as arrived from today’s schedule to add them here.</Empty>}
      </DashboardPanel>
      <DashboardPanel title="Pending requests" id="doctor-requests" link={`${appointmentsUrl}&filter=requests`} linkText="View requests">
        {listError ? <LoadError retry={retry} /> : !appointments ? <LoadingRows /> : requests.length ? <ul className="dashboard-list">
          {requests.slice(0, 5).map((visit) => <li key={visit.id}><div><strong>{visit.patient_name}</strong>
            <p>{visit.requested_start ? 'Time change · ' : ''}{clinicDate.format(new Date(visit.requested_start || visit.starts_at))} · {visitTime.format(new Date(visit.requested_start || visit.starts_at))}</p></div>
            <div className="dashboard-row-actions">
              {visit.visit_status === 'pending' ? <VisitButton visit={visit} run={run} busy={busy} />
                : <Link to={`${appointmentsUrl}&appointment=${visit.id}`}>Review change</Link>}
              {visit.visit_status === 'pending' && <button disabled={busy} onClick={() => {
                if (window.confirm(`Reject the appointment for ${visit.patient_name}? The slot will be released.`)) {
                  run(() => supabase.rpc('manage_clinic_visit', { p_id: visit.id, p_action: 'rejected' }), 'Appointment rejected.')
                }
              }}>Reject</button>}
            </div></li>)}</ul> : <Empty>You’re caught up. No requests need approval.</Empty>}
      </DashboardPanel>
      <DashboardPanel title="Upcoming follow-ups" id="doctor-followups" link="/doctor?view=followups" linkText="View follow-ups">
        {!response ? <LoadingRows /> : response.error ? <LoadError retry={retry} />
          : <FollowupRows items={details.followups.filter((item) => !item.done_at && item.day >= today).slice(0, 5)} />}
      </DashboardPanel>
      <DashboardPanel title="Recent activity" id="doctor-activity">
        {!response ? <LoadingRows /> : response.error ? <LoadError retry={retry} /> : details.activity.length ? <ul className="dashboard-list">
          {details.activity.slice(0, 6).map((item) => <li key={item.id}><div>
            <strong>{item.label}</strong><p>{item.name} · {clinicDay(new Date(item.happened))}</p></div>
            {item.chart_id && <Link to={`${recordsUrl}&chart=${item.chart_id}`}>View chart</Link>}</li>)}</ul> : <Empty>No recent clinic activity.</Empty>}
      </DashboardPanel>
      <DashboardPanel title="Outstanding invoices" id="doctor-outstanding" link="/doctor?view=balances" linkText="Open billing">
        {!response ? <LoadingRows /> : response.error ? <LoadError retry={retry} /> : details.balances.length
          ? <ul className="dashboard-list">{details.balances.slice(0, 3).map((bill) => <li key={bill.id}>
            <div><strong>{bill.name}</strong><p>{rupees(bill.due)} outstanding</p></div>
            <Link to={`${recordsUrl}&chart=${bill.patient_id}&action=billing`}>View invoices</Link>
          </li>)}</ul> : <Empty>All invoices are settled.</Empty>}
      </DashboardPanel>
      <DashboardPanel title="Clinic performance" id="doctor-performance" link="/doctor?view=reports" linkText="View reports">
        <h3>Appointments over the last 7 days</h3>
        {listError ? <LoadError retry={retry} /> : !appointments ? <LoadingRows /> : !week.some((day) => day.count)
          ? <Empty>No appointments recorded in the last seven days.</Empty> : <ul className="dashboard-bars">
          {week.map((day) => <li key={day.day} aria-label={`${day.day}, ${day.count} appointments`}>
            <strong>{day.count}</strong><span style={{ '--bar-height': `${(day.count / max) * 100}%` }} aria-hidden="true"><i /></span><small>{day.label}</small>
          </li>)}</ul>}
        <div className="dashboard-revenue"><span>Collected this month</span>
          {details ? <strong>{rupees(details.revenue)}</strong> : <strong>{response?.error ? 'Unavailable' : 'Loading…'}</strong>}</div>
      </DashboardPanel>
    </div>
  </div>
}
