import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { supabase } from './clinicClient'
import ClinicHoursList from './ClinicHoursList'
import { clinicDay, visitLabel } from './clinicFormatting'

const zone = 'Asia/Kolkata'
const displayTime = new Intl.DateTimeFormat('en-IN', { timeZone: zone, timeStyle: 'short' })
const displayDay = new Intl.DateTimeFormat('en-IN', { timeZone: zone, dateStyle: 'full' })
const dayNumber = new Intl.DateTimeFormat('en-IN', { timeZone: zone, day: 'numeric' })
const formatVisitTime = (value) => displayTime.format(new Date(value))
const weekdays = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']
const actions = {
  pending: ['confirmed', 'rejected', 'cancelled', 'no-show'],
  confirmed: ['arrived', 'cancelled', 'no-show'],
  arrived: ['waiting', 'in consultation', 'cancelled'],
  waiting: ['in consultation', 'cancelled'],
  'in consultation': ['completed'],
}
const actionNames = {
  confirmed: 'Confirm', rejected: 'Reject', arrived: 'Mark arrived', cancelled: 'Cancel',
  'no-show': 'Mark no-show', waiting: 'Mark waiting', 'in consultation': 'Start consultation',
  completed: 'Complete visit',
}

export function SlotPicker({ value, onChange, id }) {
  const [day, setDay] = useState(clinicDay)
  const [result, setResult] = useState(null)
  useEffect(() => {
    if (!day) return
    let active = true
    supabase.rpc('clinic_slots', { p_day: day }).then((response) => {
      if (active) setResult({ ...response, day })
    })
    return () => { active = false }
  }, [day])
  return <div className="clinic-fields">
    <label>Clinic date<input required type="date" min={clinicDay()} value={day} onChange={(event) => {
      setResult(null)
      setDay(event.target.value)
      onChange('')
    }} /></label>
    <label htmlFor={id}>Time (IST)</label>
    <select id={id} required value={value} onChange={(event) => onChange(event.target.value)}>
      <option value="">{!day ? 'Choose a date' : result?.day !== day ? 'Loading times…' : result.error
        ? 'Could not load times' : result.data.length ? 'Choose a time' : 'No available times'}</option>
      {result?.day === day && result.data?.map(({ starts_at }) =>
        <option key={starts_at} value={starts_at}>{formatVisitTime(starts_at)}</option>)}
    </select>
  </div>
}

function VisitActions({ visit, run, busy, expanded }) {
  const [move, setMove] = useState(false)
  const [slot, setSlot] = useState('')
  if (!actions[visit.visit_status]) return null
  async function update(action, start = null) {
    if (['cancelled', 'rejected', 'no-show'].includes(action) && !window.confirm(`${actionNames[action]} this visit?`)) return
    if (await run(() => supabase.rpc('manage_clinic_visit', { p_id: visit.id, p_action: action, p_start: start }),
      'Appointment updated.')) setMove(false)
  }
  return <details className="visit-actions" open={expanded || undefined}>
    <summary>Manage appointment</summary>
    {visit.requested_start && <>
      <p>Requested time · {displayDay.format(new Date(visit.requested_start))}, {formatVisitTime(visit.requested_start)}</p>
      <div className="actions"><button disabled={busy} onClick={() => update('approve change')}>Approve change</button>
        <button disabled={busy} onClick={() => update('decline change')}>Decline change</button></div>
    </>}
    <div className="actions">
      {actions[visit.visit_status].map((action) => <button key={action} disabled={busy} onClick={() => update(action)}>
        {actionNames[action]}
      </button>)}
      {['pending', 'confirmed'].includes(visit.visit_status) &&
        <button onClick={() => { setMove(!move); setSlot('') }}>{move ? 'Close rescheduling' : 'Move appointment'}</button>}

    </div>
    {move && <form onSubmit={(event) => { event.preventDefault(); update('move', slot) }}>
      <SlotPicker value={slot} onChange={setSlot} id={`slot-${visit.id}`} />
      <button className="primary" disabled={!slot || busy}>Save new time</button>
    </form>}
  </details>
}

function VisitNotes({ id, run, busy }) {
  const [response, setResponse] = useState(null)
  const [opened, setOpened] = useState(false)
  const [revision, setRevision] = useState(0)
  useEffect(() => {
    if (!opened) return
    let active = true
    supabase.from('clinic_visit_notes').select('id,note,created_at').eq('appointment_id', id)
      .order('created_at', { ascending: false }).limit(30).then((result) => {
        if (active) setResponse(result)
      })
    return () => { active = false }
  }, [id, opened, revision])
  return <details className="visit-actions" onToggle={(event) => setOpened(event.currentTarget.open)}>
    <summary>Internal notes</summary>
    {opened && (!response ? <p role="status">Loading notes…</p> : response.error ? <p role="alert">Could not load visit notes.</p>
      : response.data.length ? <ul className="compact-list">{response.data.map((item) =>
        <li key={item.id}><small>{displayDay.format(new Date(item.created_at))} · {formatVisitTime(item.created_at)} IST</small>
          <p>{item.note}</p></li>)}</ul> : <p>No internal notes.</p>)}
    <form onSubmit={async (event) => {
      event.preventDefault()
      const form = event.currentTarget
      const note = new FormData(form).get('note')
      if (await run(() => supabase.from('clinic_visit_notes').insert({ appointment_id: id, note }), 'Internal note added.')) {
        form.reset()
        setRevision((value) => value + 1)
      }
    }}><label>Doctor-only note<textarea required name="note" rows={2} maxLength={2500} /></label>
      <button disabled={busy}>Add note</button></form>
  </details>
}

function ScheduleCalendar({ shown, start, end, today, selectDay }) {
  const byDay = new Map()
  for (const visit of shown) {
    const day = clinicDay(new Date(visit.starts_at))
    byDay.set(day, (byDay.get(day) || 0) + 1)
  }
  const firstOffset = (start.getUTCDay() + 6) % 7
  const days = Math.round((end - start) / 86400000) + 1
  return <div className="schedule-calendar" aria-label="Appointment calendar">
    {weekdays.map((label) => <div key={label} title={label}>{label.slice(0, 3)}</div>)}
    {Array.from({ length: firstOffset }, (_, index) => <span key={`empty-${index}`} />)}
    {Array.from({ length: days }, (_, index) => {
      const date = new Date(start.getTime() + index * 86400000)
      const key = clinicDay(date)
      const count = byDay.get(key) || 0
      return <button key={key} aria-current={key === today ? 'date' : undefined}
        aria-label={`${displayDay.format(date)}, ${count} appointments`} onClick={() => selectDay(key)}>
        {dayNumber.format(date)}<small>{count ? `${count} booked` : '—'}</small>
      </button>
    })}
  </div>
}

export function ClinicSchedule({ appointments, patients, run, busy, initialFilter = '', appointmentId, allDates }) {
  const [day, setDay] = useState(clinicDay)
  const [view, setView] = useState(allDates || ['requests', 'queue'].includes(initialFilter) ? 'all' : 'day')
  const [filter, setFilter] = useState(initialFilter)
  const [idSearch, setIdSearch] = useState(appointmentId || '')
  const [page, setPage] = useState(0)
  const anchor = new Date(`${day}T12:00:00Z`)
  const today = clinicDay()
  const start = new Date(anchor)
  const end = new Date(anchor)
  if (view === 'week') {
    start.setUTCDate(start.getUTCDate() - (start.getUTCDay() + 6) % 7)
    end.setTime(start.getTime() + 6 * 86400000)
  } else if (view === 'month') {
    start.setUTCDate(1)
    end.setUTCMonth(end.getUTCMonth() + 1, 0)
  }
  const shown = appointments.filter((item) => {
    const date = clinicDay(new Date(item.starts_at))
    if (idSearch.trim()) return item.id.toLowerCase().includes(idSearch.trim().toLowerCase())
    const matchesStatus = !filter || (filter === 'requests' ? item.visit_status === 'pending' || Boolean(item.requested_start)
      : filter === 'queue' ? ['arrived', 'waiting'].includes(item.visit_status) : item.visit_status === filter)
    return matchesStatus && (view === 'all' || (date >= clinicDay(start) && date <= clinicDay(end)))
  }).sort((a, b) => Date.parse(a.starts_at) - Date.parse(b.starts_at))
  const todaysVisits = appointments.filter((visit) => clinicDay(new Date(visit.starts_at)) === today)
  const counts = [
    ['Today', todaysVisits.length], ['Registered accounts', patients?.length ?? '—'],
    ['New accounts this month', patients?.filter((patient) => clinicDay(new Date(patient.signed_up_at)).slice(0, 7) === today.slice(0, 7)).length ?? '—'],
    ['Pending requests', appointments.filter((visit) => visit.visit_status === 'pending').length],
    ...['confirmed', 'waiting', 'completed', 'cancelled', 'no-show'].map((status) =>
      [status[0].toUpperCase() + status.slice(1), todaysVisits.filter((visit) => visit.visit_status === status).length]),
  ]
  const currentPage = Math.min(page, Math.max(0, Math.ceil(shown.length / 20) - 1))
  return <>
    <div className="clinic-metrics">{counts.map(([label, count]) => <div key={label}><strong>{count}</strong><span>{label}</span></div>)}</div>
    <div className="clinic-fields">
      <label>Appointment ID<input type="search" value={idSearch} onChange={(event) => {
        setIdSearch(event.target.value); setPage(0)
      }} placeholder="Find a scanned appointment ID" /></label>
      <label>Schedule view<select value={view} onChange={(event) => { setView(event.target.value); setPage(0) }}>
        <option value="day">Day</option><option value="week">Week</option><option value="month">Month</option><option value="all">All appointments</option>
      </select></label>
      {view !== 'all' && <label>Date<input required type="date" value={day} onChange={(event) => {
        if (event.target.value) { setDay(event.target.value); setPage(0) }
      }} /></label>}
      <label>Status<select value={filter} onChange={(event) => { setFilter(event.target.value); setPage(0) }}>
        <option value="">All statuses</option>
        <option value="requests">Pending booking and time-change requests</option>
        <option value="queue">Arrived and waiting</option>
        {[...Object.keys(actions), 'completed', 'rejected', 'cancelled', 'no-show'].map((status) =>
          <option key={status} value={status}>{visitLabel({ visit_status: status })}</option>)}
      </select></label>
    </div>
    {view !== 'all' && <p>{displayDay.format(start)}{view !== 'day' && ` to ${displayDay.format(end)}`}</p>}
    {!idSearch.trim() && ['week', 'month'].includes(view) && <ScheduleCalendar shown={shown} start={start} end={end}
      today={today} selectDay={(date) => { setDay(date); setView('day'); setPage(0) }} />}
    {shown.length ? <ul className="schedule-list clinic-visit-list">{shown.slice(currentPage * 20, currentPage * 20 + 20).map((visit) =>
      <li key={visit.id}><div><strong>{visit.patient_name}</strong><p>{visit.reason}</p>
        <p><time dateTime={visit.starts_at}>{displayDay.format(new Date(visit.starts_at))} · {formatVisitTime(visit.starts_at)} IST</time>
          {' · '}{visitLabel(visit)}</p><small>Appointment ID {visit.id}</small></div>
        <div className="visit-tools"><VisitActions visit={visit} busy={busy} run={run} expanded={appointmentId === visit.id} />
        <VisitNotes id={visit.id} busy={busy} run={run} />
        <div className="actions">
          {visit.chart_id && <Link to={`/doctor?view=records&chart=${visit.chart_id}`}>Open linked chart</Link>}
          {visit.patient_id && <Link to={`/doctor?view=records&visit=${visit.id}`}>{visit.chart_id ? 'Change linked chart' : 'Link a chart'}</Link>}
        </div></div></li>)}</ul> : <p>No appointments match this view.</p>}
    {shown.length > 20 && <div className="actions">
      <button disabled={!currentPage} onClick={() => setPage(currentPage - 1)}>Previous</button>
      <span>Page {currentPage + 1} of {Math.ceil(shown.length / 20)}</span>
      <button disabled={(currentPage + 1) * 20 >= shown.length} onClick={() => setPage(currentPage + 1)}>Next</button>
    </div>}
  </>
}

function HoursRow({ row, weekday, run, busy }) {
  async function save(event) {
    event.preventDefault()
    const values = Object.fromEntries(new FormData(event.currentTarget))
    await run(() => supabase.from('clinic_hours').upsert({
      weekday, ...values, duration: Number(values.duration),
      break_start: values.break_start || null, break_end: values.break_end || null,
    }), 'Clinic hours updated.')
  }
  return <form onSubmit={save}>
    <h3>{weekdays[weekday - 1]}{!row && ' · Closed'}</h3>
    <div className="clinic-fields">
      <label>Opens<input required name="opens" type="time" defaultValue={row?.opens.slice(0, 5) || '16:30'} /></label>
      <label>Closes<input required name="closes" type="time" defaultValue={row?.closes.slice(0, 5) || '21:30'} /></label>
      <label>Minutes per appointment<select name="duration" defaultValue={row?.duration || 30}>
        {[15, 30, 45, 60].map((duration) => <option key={duration}>{duration}</option>)}</select></label>
      <label>Break starts<input name="break_start" type="time" defaultValue={row?.break_start?.slice(0, 5)} /></label>
      <label>Break ends<input name="break_end" type="time" defaultValue={row?.break_end?.slice(0, 5)} /></label>
    </div>
    <div className="actions"><button disabled={busy}>Save hours</button>{row &&
      <button type="button" disabled={busy} onClick={() => {
        if (window.confirm(`Close ${weekdays[weekday - 1]} to new bookings? Existing bookings stay scheduled.`)) {
          run(() => supabase.from('clinic_hours').delete().eq('weekday', weekday), 'Day closed.')
        }
      }}>Close this day</button>}</div>
  </form>
}

export function ClinicHours({ run, revision, busy, admin }) {
  const [data, setData] = useState(null)
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    let active = true
    Promise.all([
      admin ? supabase.from('clinic_hours').select('weekday,opens,closes,duration,break_start,break_end').order('weekday')
        : supabase.rpc('clinic_public_hours'),
      admin ? supabase.from('clinic_closures').select('day,reason').gte('day', clinicDay()).order('day') : { data: [] },
    ]).then(([hours, closures]) => { if (active) setData({ hours, closures }) })
    return () => { active = false }
  }, [admin, revision, attempt])
  if (!data) return <p role="status">Loading clinic hours…</p>
  if (data.hours.error || data.closures.error) return <div role="alert"><p>Clinic hours couldn’t load.</p>
    <button type="button" onClick={() => { setData(null); setAttempt((value) => value + 1) }}>Retry clinic hours</button>
  </div>
  if (!admin) return <><h3>Clinic hours (IST)</h3>{data.hours.data.length
    ? <ClinicHoursList hours={data.hours.data} />
    : <p>Online booking is currently closed.</p>}</>
  return <section className="panel">
    <h2>Clinic hours and closures</h2>
    <p>All times use India Standard Time. Changes apply to available slots. Review existing bookings separately when closing a day.</p>
    <div className="clinic-workflow">{weekdays.map((label, index) => {
      const row = data.hours.data.find((item) => item.weekday === index + 1)
      return <HoursRow key={JSON.stringify([label, row])} row={row} weekday={index + 1} run={run} busy={busy} />
    })}</div>
    <h3>Blocked dates</h3>
    <form onSubmit={async (event) => {
      event.preventDefault()
      const form = event.currentTarget
      const closure = Object.fromEntries(new FormData(form))
      if (await run(() => supabase.from('clinic_closures').insert(closure), 'Date blocked.')) form.reset()
    }}>
      <div className="clinic-fields">
        <label>Date<input name="day" required type="date" min={clinicDay()} /></label>
        <label>Reason<input name="reason" required maxLength={200} /></label>
      </div>
      <button disabled={busy}>Block date</button>
    </form>
    <ul className="schedule-list">{data.closures.data.map(({ day, reason }) => <li key={day}><span>{day} · {reason}</span>
      <button disabled={busy} onClick={() => {
        if (window.confirm('Reopen this date to bookings?')) {
          run(() => supabase.from('clinic_closures').delete().eq('day', day), 'Date reopened.')
        }
      }}>Remove closure</button></li>)}</ul>
  </section>
}
