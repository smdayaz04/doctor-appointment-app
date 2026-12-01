import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { supabase } from './clinicClient'
import { visitLabel } from './clinicFormatting'

const displayDate = new Intl.DateTimeFormat('en-IN', {
  timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short',
})
const currency = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' })

export function PatientOverview({ userId, name, nextVisit, recentVisit, revision, listError }) {
  const [result, setResult] = useState(null)
  useEffect(() => {
    let active = true
    supabase.rpc('clinic_patient_overview').then((response) => {
      if (active) setResult(response)
    })
    return () => { active = false }
  }, [userId, revision])
  const data = result?.data
  return <section className="patient-home" aria-labelledby="patient-home-title">
    <div className="patient-welcome">
      <div><h2 id="patient-home-title">{name ? `Welcome, ${name}` : 'Welcome to your patient portal'}</h2>
        <p>Manage your appointments and view updates shared by the clinic.</p></div>
      <Link className="button primary" to="/portal#booking">Book appointment <span aria-hidden="true">↗</span></Link>
    </div>
    <div className="patient-home-grid">
      <article className="patient-next">
        <h3>Next appointment</h3>
        {listError ? <p role="alert">Appointments are temporarily unavailable.</p> : nextVisit ? <>
          <strong>{displayDate.format(new Date(nextVisit.starts_at))} IST</strong>
          <p>{nextVisit.patient_name} · {visitLabel(nextVisit)}</p>
        </> : <p>{nextVisit === undefined ? 'Loading your appointments…' : 'No upcoming visits scheduled.'}</p>}
        <Link to="/portal#appointments">View my appointments</Link>
        {recentVisit && <p className="patient-previous">Last completed visit · {displayDate.format(new Date(recentVisit.starts_at))} IST</p>}
      </article>
      <article className="patient-shared">
        <h3>Shared care and bills</h3>
        {!result ? <p role="status">Loading your care summary…</p> : result.error ? <p role="alert">Could not load the care summary.</p>
          : <dl>
            <div><dt>Shared prescriptions</dt><dd>{data.prescriptions}</dd></div>
            <div><dt>Treatment records</dt><dd>{data.treatment_updates}</dd></div>
            <div><dt>Outstanding bills</dt><dd>{data.outstanding_bills ? currency.format(Number(data.outstanding) / 100) : 'None'}</dd></div>
          </dl>}
        <Link to="/portal?view=records">Open records and billing</Link>
      </article>
    </div>
  </section>
}

export function DoctorAccountAccess({ run, busy, revision }) {
  const [result, setResult] = useState(null)
  useEffect(() => {
    let active = true
    supabase.rpc('clinic_doctor_account_status').then((response) => {
      if (active) setResult(response)
    })
    return () => { active = false }
  }, [revision])
  return <section className="panel">
    <h2>Doctor account access</h2>
    {!result ? <p role="status">Checking your account role…</p> : result.error ? <p role="alert">Could not check your account role.</p>
      : result.data !== 'primary' ? <p>You have doctor access. The primary doctor manages sign-in invitations.</p>
        : <><p>The account must first sign in with Google. Activating it grants access to clinical records and billing. Both doctor accounts stay active if you transfer the primary designation.</p>
          <form onSubmit={async (event) => {
            event.preventDefault()
            const form = event.currentTarget
            const data = new FormData(form)
            const email = data.get('email').trim()
            const primary = data.has('primary')
            if (!window.confirm(`Grant ${email} full doctor access${primary ? ' and transfer the primary designation' : ''}?`)) return
            if (await run(() => supabase.rpc('activate_clinic_doctor', { p_email: email, p_primary: primary }),
              primary ? 'Primary doctor updated. Your account still has doctor access.' : 'Doctor access granted.')) form.reset()
          }}>
            <label>Verified Google email<input name="email" type="email" required maxLength={254} autoComplete="off" /></label>
            <label className="show-password"><input type="checkbox" name="primary" /> Make this account the primary doctor</label>
            <button className="primary" disabled={busy}>Activate doctor access</button>
          </form></>}
  </section>
}
