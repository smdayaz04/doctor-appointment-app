import { useEffect, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { supabase } from './clinicClient'
import { SlotPicker } from './ClinicSchedule'
import { InvoiceDesk } from './ClinicFinance'
import { PrintDocument } from './ClinicDocuments'
import { clinicDay, downloadFile, visitLabel } from './clinicFormatting'

const patientColumns = 'id,name,account_id,birth_date,phone,created_at'
const prescriptions = [
  ['diagnosis', 'Diagnosis'], ['instructions', 'Instructions'], ['qualifications', 'Doctor qualifications', true],
  ['registration', 'Professional registration number', true], ['signoff', 'Doctor sign-off', true],
]
const recordFields = {
  consultation: [['complaint', 'Chief complaint', true], ['symptoms', 'Symptoms'], ['findings', 'Examination findings'],
    ['diagnosis', 'Diagnosis'], ['recommendation', 'Treatment recommendation'], ['notes', 'Clinical notes']],
  history: [['allergies', 'Allergies'], ['conditions', 'Medical conditions'], ['medications', 'Current medications'],
    ['dental', 'Dental history'], ['notes', 'Clinical notes']],
  tooth: [['notes', 'Tooth notes']],
  treatment: [['description', 'Treatment description', true], ['affected_area', 'Tooth or affected area'], ['sessions', 'Planned sessions', true, 'number'],
    ['cost', 'Estimated cost (INR)', false, 'number'], ['notes', 'Progress and treatment summary']],
  session: [['notes', 'Session notes', true]],
  prescription: prescriptions,
  amendment: [['correction', 'Correction and reason', true]],
  report: [['notes', 'Report description'], ['consent', 'Consent or authority to retain this document', true]],
}
const recordNames = {
  consultation: 'Consultation', history: 'Medical and dental history', tooth: 'Tooth finding', treatment: 'Treatment plan',
  session: 'Treatment session', prescription: 'Prescription', amendment: 'Amendment', report: 'Medical report',
}
const secondaryLabels = { condition: 'Condition', stage: 'Status', tooth: 'FDI tooth' }
const fieldLabel = (kind, field) => recordFields[kind]?.find(([key]) => key === field)?.[1] || secondaryLabels[field] || field
const toothRows = [
  [18, 17, 16, 15, 14, 13, 12, 11, 21, 22, 23, 24, 25, 26, 27, 28],
  [48, 47, 46, 45, 44, 43, 42, 41, 31, 32, 33, 34, 35, 36, 37, 38],
]

export function AccountDetails({ userId, run, busy, revision, readOnly = false }) {
  const [result, setResult] = useState(null)
  useEffect(() => {
    let active = true
    supabase.from('clinic_account_details').select('*').eq('user_id', userId).maybeSingle().then((response) => {
      if (active) setResult(response)
    })
    return () => { active = false }
  }, [userId, revision])
  const fields = [
    ['phone', 'Phone', 'tel', 30], ['birth_date', 'Date of birth', 'date'], ['gender', 'Gender (optional)', 'text', 60],
    ['address', 'Address', 'text', 500], ['emergency_contact', 'Emergency contact', 'text', 150],
    ['allergies', 'Allergies', null, 2500], ['conditions', 'Medical conditions', null, 2500],
    ['medications', 'Current medications', null, 2500],
  ]
  return <section className="panel">
    <h2>{readOnly ? 'Account holder details' : 'Contact and medical history'}</h2>
    <p>These details describe the account holder. Bring any updates for another patient to their next visit.</p>
    {!result ? <p role="status">Loading details…</p> : result.error ? <p role="alert">Could not load account details.</p>
      : readOnly ? <dl>{fields.filter(([key]) => result.data?.[key]).map(([key, label]) =>
        <div key={key}><dt>{label}</dt><dd>{result.data[key]}</dd></div>)}</dl>
      : <form key={JSON.stringify(result.data)} onSubmit={async (event) => {
        event.preventDefault()
        const payload = Object.fromEntries([...new FormData(event.currentTarget)].map(([key, value]) => [key, value.trim() || null]))
        await run(() => supabase.from('clinic_account_details').upsert({ user_id: userId, ...payload }), 'Details saved.')
      }}>
        <div className="clinic-fields">{fields.map(([key, label, type, limit]) => <label key={key}>{label}
          {type ? <input type={type} name={key} maxLength={limit} max={type === 'date' ? clinicDay() : undefined}
            defaultValue={result.data?.[key] || ''} /> : <textarea name={key} maxLength={limit} defaultValue={result.data?.[key] || ''} />}
        </label>)}</div><button className="primary" disabled={busy}>Save details</button>
      </form>}
  </section>
}

export function VisitFeedback({ appointment, run, busy }) {
  return <details className="visit-actions"><summary>Leave private feedback</summary>
    <form onSubmit={async (event) => {
      event.preventDefault()
      const form = event.currentTarget
      const values = new FormData(form)
      if (await run(() => supabase.from('clinic_feedback').insert({
        appointment_id: appointment.id, rating: Number(values.get('rating')), comments: values.get('comments').trim(),
      }), 'Feedback sent to the doctor.')) {
        form.reset()
        form.closest('details').open = false
      }
    }}>
      <label>Rating<select name="rating" required defaultValue=""><option value="">Choose a rating</option>
        {[5, 4, 3, 2, 1].map((rating) => <option key={rating} value={rating}>{rating} / 5</option>)}</select></label>
      <label>Comments<textarea name="comments" maxLength={1500} /></label>
      <button disabled={busy}>Send feedback</button>
    </form>
  </details>
}

function ChartForm({ patient, accounts, run, busy }) {
  return <form onSubmit={async (event) => {
    event.preventDefault()
    const form = event.currentTarget
    const payload = Object.fromEntries(new FormData(form))
    const accountId = payload.account_id || null
    if (patient?.account_id && accountId !== patient.account_id &&
      !window.confirm('Change portal access? Prior record and invoice releases will be revoked.')) return
    const values = {
      name: payload.name.trim(), birth_date: payload.birth_date || null, phone: payload.phone.trim() || null,
      account_id: accountId, authorization_note: accountId ? payload.authorization.trim() : null,
    }
    if (accountId && !values.authorization_note) {
      const authorization = form.elements.namedItem('authorization')
      authorization.setCustomValidity('Record the verified identity or guardian authority before linking this account.')
      authorization.reportValidity()
      return
    }
    if (await run(() => patient ? supabase.from('clinic_patients').update(values).eq('id', patient.id)
      : supabase.from('clinic_patients').insert(values), patient ? 'Patient chart updated.' : 'Patient chart created.') && !patient) form.reset()
  }}>
    <div className="clinic-fields">
      <label>Patient full name<input name="name" maxLength={100} required defaultValue={patient?.name} /></label>
      <label>Birth date<input name="birth_date" type="date" max={clinicDay()} defaultValue={patient?.birth_date ?? ''} /></label>
      <label>Phone<input name="phone" type="tel" maxLength={30} defaultValue={patient?.phone ?? ''} /></label>
      <label>Verified patient or guardian account<select name="account_id" defaultValue={patient?.account_id ?? ''} onChange={(event) =>
        event.currentTarget.form.elements.namedItem('authorization').setCustomValidity('')}>
        <option value="">No portal account</option>
        {accounts?.map((account) => <option value={account.patient_id} key={account.patient_id}>
          {account.patient_name} · {account.email}</option>)}
      </select></label>
      <label>Identity or guardian verification note<input name="authorization" maxLength={500}
        placeholder="Required when a portal account is linked" onInput={(event) => event.target.setCustomValidity('')} /></label>
    </div>
    <button className="primary" disabled={busy}>{patient ? 'Save chart details' : 'Create patient chart'}</button>
  </form>
}

function RecordForm({ patient, kind, tooth, original, records, busy, run, done }) {
  const [related, setRelated] = useState(null)
  useEffect(() => {
    if (!['session', 'amendment'].includes(kind)) return
    let active = true
    supabase.rpc('read_clinic_records', { p_patient: patient.id, p_offset: 0, p_kind: kind === 'session' ? 'treatment' : null })
      .then((response) => { if (active) setRelated(response) })
    return () => { active = false }
  }, [kind, patient.id])
  const [medicines, setMedicines] = useState(() => original?.details.medicines?.length || 1)
  const [stage, setStage] = useState(original?.details.stage || '')
  async function save(event) {
    event.preventDefault()
    const form = event.currentTarget
    const fd = new FormData(form)
    const finalized = event.nativeEvent.submitter?.value !== 'draft'
    const details = Object.fromEntries(recordFields[kind].map(([field]) => [field, fd.get(field).trim()]).filter(([, value]) => value))
    if (kind === 'tooth') Object.assign(details, { tooth, condition: fd.get('condition'), stage: fd.get('stage') })
    if (kind === 'treatment' || kind === 'session') details.stage = fd.get('stage')
    if (kind === 'prescription') details.medicines = Array.from({ length: medicines }, (_, index) =>
      Object.fromEntries(['medicine', 'dosage', 'frequency', 'duration'].map((key) => [key, fd.get(`${key}-${index}`).trim()])))
    const file = kind === 'report' ? fd.get('file') : null
    const saved = await run(async () => {
      if (file) {
        const extensions = { 'application/pdf': 'pdf', 'image/jpeg': 'jpg', 'image/png': 'png' }
        const extension = extensions[file.type]
        const signature = [...new Uint8Array(await file.slice(0, 8).arrayBuffer())]
        const magic = { pdf: [37,80,68,70,45], jpg: [255,216,255], png: [137,80,78,71,13,10,26,10] }
        if (!extension || file.size > 10 * 1024 * 1024 || !magic[extension].every((byte, index) => signature[index] === byte)) {
          return { error: { message: 'Choose a valid PDF, JPEG or PNG up to 10 MB.' } }
        }
        details.path = `${patient.id}/${crypto.randomUUID()}.${extension}`
        const result = await supabase.storage.from('clinic-reports').upload(details.path, file, { contentType: file.type })
        if (result.error) return result
      }
      const payload = {
        title: fd.get('title').trim() || (!finalized ? 'Consultation draft' : ''), details, event_date: fd.get('event_date') || clinicDay(),
        follow_up: fd.get('follow_up') || null, finalized, shared: finalized && fd.get('shared') === 'on',
      }
      const result = await (original
        ? supabase.from('clinic_records').update(payload).eq('id', original.id)
        : supabase.from('clinic_records').insert({ ...payload, patient_id: patient.id, kind, parent_id: fd.get('parent_id') || null }))
      if (result.error && file) await supabase.storage.from('clinic-reports').remove([details.path])
      return result
    }, finalized ? 'Clinical record saved.' : 'Draft saved.')
    if (saved) done()
  }
  return <form onSubmit={save} className="clinic-form">
    <h3>{original ? 'Edit draft' : recordNames[kind]}{kind === 'tooth' && ` · FDI ${tooth}`}</h3>
    <div className="clinic-fields">
      <label>Title<input name="title" required maxLength={150} defaultValue={original?.title} /></label>
      <label>Record date<input name="event_date" required type="date" defaultValue={original?.event_date || clinicDay()} /></label>
      <label>Follow-up date<input name="follow_up" type="date" defaultValue={original?.follow_up || ''} /></label>
      {kind === 'tooth' && <label>Condition<select name="condition" required defaultValue="">
        <option value="">Choose a condition</option>
        {['Cavity', 'Filling', 'Missing', 'Extraction', 'Crown', 'Root canal', 'Other'].map((label) => <option key={label}>{label}</option>)}
      </select></label>}
      {['tooth', 'treatment', 'session'].includes(kind) && <label>Status<select name="stage" required value={stage}
        onChange={(event) => setStage(event.target.value)}>
        <option value="">Choose a status</option>{(kind === 'tooth' ? ['Proposed', 'Observed', 'Completed']
          : ['Planned', 'In progress', 'Completed', 'Discontinued']).map((option) => <option key={option}>{option}</option>)}
      </select></label>}
      {['amendment', 'session'].includes(kind) && <label>Related {kind === 'session' ? 'treatment plan' : 'record'}
        <select required name="parent_id" defaultValue=""><option value="">Choose a record</option>
          {(related?.data || records).filter((record) => kind === 'session' ? record.kind === 'treatment' : record.finalized).map((record) =>
            <option value={record.id} key={record.id}>{record.event_date} · {record.title}</option>)}
        </select>{related?.error && <small role="alert">Could not load all related records.</small>}</label>}
      {kind === 'report' && <label>PDF or image (up to 10 MB)<input name="file" type="file" required accept="application/pdf,image/jpeg,image/png" /></label>}
      {recordFields[kind].map(([key, label, required, type]) => <label key={key}>{label}
        {type ? <input name={key} required={required} type={type} min={key === 'sessions' ? 1 : 0}
          step={key === 'cost' ? '.01' : '1'} defaultValue={original?.details[key]} />
          : <textarea name={key} required={required} rows={2} maxLength={2000} defaultValue={original?.details[key]} />}
      </label>)}
    </div>
    {kind === 'prescription' && <>
      <p>Enter only medicines prescribed and signed off by the treating doctor.</p>
      {Array.from({ length: medicines }, (_, index) => <fieldset key={index}><legend>Medicine {index + 1}</legend>
        <div className="clinic-fields">{['medicine', 'dosage', 'frequency', 'duration'].map((field) =>
          <label key={field}>{field[0].toUpperCase() + field.slice(1)}<input required name={`${field}-${index}`}
            maxLength={150} defaultValue={original?.details.medicines?.[index]?.[field]} /></label>)}</div>
      </fieldset>)}
      <div className="actions"><button type="button" disabled={medicines >= 12} onClick={() => setMedicines(medicines + 1)}>Add medicine</button>
        <button type="button" disabled={medicines <= 1} onClick={() => setMedicines(medicines - 1)}>Remove last medicine</button></div>
    </>}
    {patient.account_id && <label className="show-password"><input name="shared" type="checkbox" /> Release finalized record to the verified account</label>}
    <div className="actions">
      <button className="primary" disabled={busy}>{kind === 'treatment' && stage !== 'Completed' && stage !== 'Discontinued'
        ? 'Finalize plan' : 'Save finalized record'}</button>
      {['consultation', 'treatment'].includes(kind) && <button value="draft" formNoValidate={kind === 'consultation'} disabled={busy}>Save draft</button>}
      <button type="button" onClick={done}>Close editor</button>
    </div>
  </form>
}

function RecordDetails({ record, patient, admin, run, busy, edit, records }) {
  const details = <><dl>{Object.entries(record.details).filter(([key]) => !['path', 'medicines'].includes(key)).map(([key, value]) =>
    <div key={key}><dt>{fieldLabel(record.kind, key)}</dt><dd>{key === 'stage' && record.progress_status ? record.progress_status : String(value)}</dd></div>)}</dl>
    {record.details.medicines?.length > 0 && <table className="clinic-table"><thead><tr>
      <th>Medicine</th><th>Dosage</th><th>Frequency</th><th>Duration</th></tr></thead><tbody>
      {record.details.medicines.map((item, index) => <tr key={index}>
        <td>{item.medicine}</td><td>{item.dosage}</td><td>{item.frequency}</td><td>{item.duration}</td>
      </tr>)}</tbody></table>}
    {record.follow_up && <p>Follow-up · {record.follow_up}{record.follow_up_done_at && ' · Completed'}</p>}</>
  const [fileError, setFileError] = useState('')
  const [preview, setPreview] = useState('')
  const [open, setOpen] = useState(false)
  const [progress, setProgress] = useState(null)
  useEffect(() => () => { if (preview) URL.revokeObjectURL(preview) }, [preview])
  useEffect(() => {
    if (!open || record.kind !== 'treatment') return
    let active = true
    supabase.rpc('clinic_treatment_progress', { p_plan: record.id }).then((result) => {
      if (active) setProgress(result)
    })
    return () => { active = false }
  }, [open, record.id, record.kind, records])
  async function openReport(viewInline = false) {
    setFileError('')
    const { data, error } = await supabase.storage.from('clinic-reports').download(record.details.path)
    if (error) setFileError('Could not download this report.')
    else if (viewInline) setPreview(URL.createObjectURL(data))
    else downloadFile(`report-${record.id}.${record.details.path.split('.').at(-1)}`, data)
  }
  return <details className="clinical-entry" onToggle={(event) => setOpen(event.currentTarget.open)}>
    <summary><strong>{record.title}</strong><span>{record.event_date} · {recordNames[record.kind]}{!record.finalized && ' · Draft'}</span></summary>
    {record.parent_id && <p>Related record · {records.find((item) => item.id === record.parent_id)?.title || record.parent_id}</p>}
    {details}
    {open && record.kind === 'treatment' && (progress?.error ? <p role="alert">Session totals are unavailable.</p>
      : progress?.data && <p>{progress.data.completed} completed {admin ? 'sessions' : 'shared sessions'}{admin && progress.data.planned != null &&
        ` · ${Math.max(0, progress.data.planned - progress.data.completed)} remaining`}</p>)}
    {admin && <p className="record-meta">
      Recorded {new Date(record.created_at).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })} IST
      {record.author_id && <> · Author account <span title={record.author_id}>{record.author_id.slice(0, 8)}</span></>}
      {record.finalized_by && record.finalized_at && <> · Finalized {clinicDay(new Date(record.finalized_at))} by account <span
        title={record.finalized_by}>{record.finalized_by.slice(0, 8)}</span></>}
    </p>}
    {fileError && <p role="alert">{fileError}</p>}
    {preview && <div className="report-preview">
      <img src={preview} alt={record.title} />
      <button onClick={() => setPreview('')}>Close image</button>
    </div>}
    <div className="actions">
      {record.kind === 'report' && <>
        {/\.(jpg|png)$/i.test(record.details.path) && !preview && <button onClick={() => openReport(true)}>View image</button>}
        <button onClick={() => openReport()}>Download report</button>
      </>}
      {record.finalized && ['prescription', 'consultation', 'treatment'].includes(record.kind) &&
        <PrintDocument title={recordNames[record.kind]}><p>{patient.name} · {record.event_date}</p><p>{record.title}</p>{details}</PrintDocument>}
      {admin && record.finalized && record.follow_up && !record.follow_up_done_at &&
        ['consultation', 'treatment', 'session', 'prescription'].includes(record.kind) && <button disabled={busy} onClick={() =>
          run(() => supabase.from('clinic_records').update({ follow_up_done_at: new Date().toISOString() }).eq('id', record.id),
            'Follow-up marked complete.')}>Complete follow-up</button>}
      {admin && !record.finalized && <button disabled={busy} onClick={() => edit(record)}>Edit {record.kind === 'treatment' ? 'plan' : 'draft'}</button>}
      {admin && record.finalized && (patient.account_id || record.shared) && <button disabled={busy} onClick={() => {
        if (record.shared || window.confirm('Release this record to the verified portal account?')) {
          run(() => supabase.from('clinic_records').update({ shared: !record.shared }).eq('id', record.id),
            record.shared ? 'Portal access revoked.' : 'Record released.')
        }
      }}>{record.shared ? 'Revoke portal access' : 'Release to portal'}</button>}
    </div>
    {admin && record.kind === 'treatment' && record.finalized && <details className="visit-actions">
      <summary>Update treatment progress</summary>
      <form onSubmit={async (event) => {
        event.preventDefault()
        const form = event.currentTarget
        const fd = new FormData(form)
        if (await run(() => supabase.rpc('update_clinic_treatment', {
          p_plan: record.id, p_stage: fd.get('stage'), p_notes: fd.get('notes'),
        }), 'Treatment progress updated.')) form.reset()
      }}>
        <label>Plan status<select name="stage" key={record.progress_status || record.details.stage}
          defaultValue={record.progress_status || record.details.stage}>
          {['Planned', 'In progress', 'Completed', 'Discontinued'].map((stage) => <option key={stage}>{stage}</option>)}
        </select></label>
        <label>Progress note<textarea name="notes" required maxLength={2000} rows={2} /></label>
        <button disabled={busy}>Save progress</button>
      </form>
    </details>}
  </details>
}

function WalkIn({ patient, run, busy, followup = false, expanded = false }) {
  const [slot, setSlot] = useState('')
  return <details className="clinical-entry" id="chart-booking" open={followup || expanded || undefined}>
    <summary>{followup ? 'Book next visit' : 'Schedule a walk-in'}</summary>
    <form onSubmit={async (event) => {
      event.preventDefault()
      const form = event.currentTarget
      if (await run(() => supabase.rpc(followup ? 'book_clinic_followup' : 'book_clinic_walk_in', {
        p_chart: patient.id, p_time: slot, p_reason: new FormData(form).get('reason'),
      }), followup ? 'Follow-up appointment booked.' : 'Walk-in added to the schedule.')) { form.reset(); setSlot('') }
    }}>
      <SlotPicker id="walk-in-slot" value={slot} onChange={setSlot} />
      <label>Reason for visit<input required name="reason" maxLength={300} defaultValue={followup ? 'Follow-up visit' : ''} /></label>
      <button disabled={busy || !slot}>{followup ? 'Book follow-up' : 'Add walk-in'}</button>
    </form>
  </details>
}

async function exportRecordBundle(patient) {
  const records = []
  for (let offset = 0; ; offset += 50) {
    const result = await supabase.rpc('read_clinic_records', { p_patient: patient.id, p_offset: offset })
    if (result.error) return result
    records.push(...result.data)
    if (result.data.length < 50) break
  }
  const invoices = []
  for (let offset = 0; ; offset += 50) {
    const result = await supabase.from('clinic_invoices').select('*,clinic_payments(*)')
      .eq('patient_id', patient.id).order('id').range(offset, offset + 49)
    if (result.error) return result
    invoices.push(...result.data)
    if (result.data.length < 50) break
  }
  downloadFile(`clinic-records-${patient.id}.json`, new Blob([JSON.stringify({ patient, records, invoices }, null, 2)],
    { type: 'application/json' }))
  return { error: null }
}

function CorrectionRequests({ patient, admin, run, busy, revision }) {
  const [result, setResult] = useState(null)
  const [page, setPage] = useState(0)
  useEffect(() => {
    let active = true
    supabase.from('clinic_corrections').select('id,request,response,created_at').eq('patient_id', patient.id)
      .order('created_at', { ascending: false }).order('id').range(page * 15, page * 15 + 14)
      .then((data) => { if (active) setResult(data) })
    return () => { active = false }
  }, [patient.id, revision, page])
  return <section className="panel">
    <h2>Record correction requests</h2>
    {!admin && <form onSubmit={async (event) => {
      event.preventDefault()
      const form = event.currentTarget
      const request = new FormData(form).get('request').trim()
      if (await run(() => supabase.from('clinic_corrections').insert({ patient_id: patient.id, request }), 'Correction request sent.')) form.reset()
    }}>
      <label>Describe what needs correcting<textarea name="request" required maxLength={2500} rows={3} /></label>
      <button disabled={busy}>Send to doctor</button>
    </form>}
    {!result ? <p role="status">Loading correction requests…</p> : result.error ? <p role="alert">Could not load correction requests.</p>
      : result.data.length ? result.data.map((item) => <details className="clinical-entry" key={item.id}>
        <summary>{clinicDay(new Date(item.created_at))} · {item.response ? 'Answered' : 'Awaiting review'}</summary>
        <p>{item.request}</p>{item.response ? <p><strong>Doctor response</strong><br />{item.response}</p>
          : admin && <form onSubmit={async (event) => {
            event.preventDefault()
            const response = new FormData(event.currentTarget).get('response').trim()
            await run(() => supabase.from('clinic_corrections').update({ response }).eq('id', item.id), 'Response saved.')
          }}>
            <label>Response<textarea name="response" required maxLength={2500} rows={3} /></label>
            <p>For finalized clinical records, add an amendment to the record before answering.</p>
            <button disabled={busy}>Save response</button>
          </form>}
      </details>) : <p>No correction requests.</p>}
    {result && !result.error && (page > 0 || result.data.length === 15) && <div className="actions">
      <button disabled={!page} onClick={() => setPage(page - 1)}>Previous requests</button>
      <button disabled={result.data.length < 15} onClick={() => setPage(page + 1)}>Next requests</button>
    </div>}
  </section>
}

function ClinicalChart({ patient, accounts, admin, run, busy, revision, action }) {
  const recordAction = ['consultation', 'prescription', 'treatment', 'history', 'report'].includes(action)
  const [kind, setKind] = useState(() => admin && ['consultation', 'prescription'].includes(action) ? action : '')
  const [original, setOriginal] = useState(null)
  const [tooth, setTooth] = useState(null)
  const [toothHistory, setToothHistory] = useState(null)
  const [page, setPage] = useState(0)
  const [result, setResult] = useState(null)
  const [filter, setFilter] = useState(() => recordAction ? action : '')
  const [timeline, setTimeline] = useState(null)
  const isOverview = !action || ['book', 'walkin'].includes(action)
  const isBilling = ['billing', 'invoice'].includes(action)
  useEffect(() => {
    let active = true
    supabase.rpc('read_clinic_records', { p_patient: patient.id, p_offset: page * 50, p_kind: filter || null }).then((response) => {
      if (active) setResult(response)
    })
    return () => { active = false }
  }, [patient.id, page, revision, filter])
  useEffect(() => {
    if (!tooth) return
    let active = true
    supabase.rpc('read_clinic_tooth_history', { p_patient: patient.id, p_tooth: tooth }).then((response) => {
      if (active) setToothHistory({ ...response, tooth })
    })
    return () => { active = false }
  }, [patient.id, tooth, revision])
  useEffect(() => {
    if (!admin || action) return
    let active = true
    Promise.all([
      supabase.from('clinic_appointments').select('id,starts_at,visit_status,reason').eq('chart_id', patient.id)
        .order('starts_at', { ascending: false }).limit(15),
      supabase.from('clinic_invoices').select('id,created_at,clinic_payments(id,created_at)').eq('patient_id', patient.id)
        .order('created_at', { ascending: false }).limit(15),
    ]).then(([appointments, invoices]) => {
      if (!active) return
      const error = appointments.error || invoices.error
      if (error) { setTimeline({ error }); return }
      const visits = appointments.data.map((visit) => ({ id: visit.id, date: visit.starts_at, title: visit.reason,
        label: visitLabel(visit), href: `/doctor?view=appointments&appointment=${visit.id}` }))
      const billing = invoices.data.flatMap((invoice) => [
        { id: invoice.id, date: invoice.created_at, title: 'Invoice issued', label: 'Billing', tab: 'billing' },
        ...invoice.clinic_payments.map((payment) => ({ id: payment.id, date: payment.created_at,
          title: 'Payment recorded', label: 'Billing', tab: 'billing' })),
      ])
      setTimeline({ items: [...visits, ...billing] })
    })
    return () => { active = false }
  }, [patient.id, admin, action, revision])
  const records = result?.data || []
  const currentToothHistory = toothHistory?.tooth === tooth ? toothHistory : null
  const done = () => { setOriginal(null); setKind('') }
  const history = [
    ...(timeline?.items || []),
    ...records.map((record) => ({ id: record.id, date: record.event_date, label: recordNames[record.kind],
      title: record.title, tab: record.kind === 'tooth' ? 'dental' : record.kind })),
  ].sort((a, b) => Date.parse(b.date) - Date.parse(a.date))
  return <>
    <section className="panel">
      <h2>{patient.name}</h2><p>Patient ID · {patient.id}</p>
      {admin && <>
        <nav className="chart-tabs" aria-label="Patient chart sections">
          {[['', 'Overview'], ['history', 'Medical & dental history'], ['consultation', 'Consultations'], ['dental', 'Dental chart'],
            ['prescription', 'Prescriptions'], ['treatment', 'Treatment plans'], ['report', 'Reports & X-rays'],
            ['billing', 'Billing'], ['correction', 'Corrections']]
            .map(([tab, label]) => <Link key={label} aria-current={action === tab ? 'page' : undefined}
              to={`/doctor?view=records&chart=${patient.id}${tab ? `&action=${tab}` : ''}`}>{label}</Link>)}
        </nav>
        {isOverview && <>
        <details className="clinical-entry"><summary>Patient identity and access</summary>
          <ChartForm key={JSON.stringify(patient)} patient={patient} accounts={accounts} run={run} busy={busy} />
        </details>
        <WalkIn patient={patient} run={run} busy={busy} followup={action === 'book'} expanded={action === 'walkin'} />
        </>}
      </>}
      {!admin && <button disabled={busy} onClick={() => run(() => exportRecordBundle(patient), 'Record export downloaded.')}>Download record data</button>}
    </section>
    {admin && action === 'dental' && <section className="panel">
      <h2>Permanent teeth</h2>
      <p>Select a tooth to see its history or add a finding. FDI numbering follows the patient’s left and right.</p>
      <p className="tooth-key"><strong>Tooth history</strong> shows the condition, date, and whether treatment was planned or completed. A mint button marks the tooth you have selected.</p>
      <div className="odontogram">{toothRows.map((row, index) => <div className="tooth-row" key={row[0]}>
        <span>{index ? 'Lower arch' : 'Upper arch'}</span>
        {row.map((number) => <button key={number} type="button" aria-pressed={number === tooth} onClick={() => setTooth(number)}>{number}</button>)}
      </div>)}</div>
      {tooth && <div className="tooth-history"><h3>Tooth {tooth}</h3>
        {!currentToothHistory ? <p role="status">Loading tooth history…</p> : currentToothHistory.error
          ? <p role="alert">Could not load tooth history.</p>
          : currentToothHistory.data.length ? <ul className="compact-list">{currentToothHistory.data.map((record) =>
            <li key={record.id}>{record.event_date} · {record.details.condition} · {record.details.stage}
              {record.details.notes && <p>{record.details.notes}</p>}</li>)}</ul> : <p>No findings yet.</p>}
        <button onClick={() => { setOriginal(null); setKind('tooth'); requestAnimationFrame(() => document.getElementById('clinical-editor')?.scrollIntoView()) }}>
          Add tooth finding</button>
      </div>}
    </section>}
    {admin && !action && <section className="panel">
      <h2>Patient timeline</h2>
      <p>Linked appointments, clinical entries, invoices and recorded payments appear here.</p>
      {(!result || !timeline) && <p role="status">Loading chart history…</p>}
      {(result?.error || timeline?.error) && <p role="alert">Some chart history could not be loaded.</p>}
      {history.length ? <ol className="patient-timeline">{history.slice(0, 20).map((item) =>
        <li key={item.id}><span>{item.label} · {item.date.length === 10 ? item.date : clinicDay(new Date(item.date))}</span>
          <Link to={item.href || `/doctor?view=records&chart=${patient.id}&action=${['consultation','history','dental','prescription','treatment','report','billing'].includes(item.tab) ? item.tab : 'all'}`}>
            {item.title}</Link></li>)}</ol> : result && timeline && !result.error && !timeline.error && <p>No chart activity yet.</p>}
      <Link to={`/doctor?view=records&chart=${patient.id}&action=history`}>Open medical and dental history</Link>
      {' · '}<Link to={`/doctor?view=records&chart=${patient.id}&action=all`}>All clinical records</Link>
    </section>}
    {(!admin && !isBilling || admin && recordAction || kind === 'tooth' || action === 'all') && <section className="panel">
    <h2>{admin ? 'Clinical records' : 'Treatment timeline and records'}</h2>
      {admin && <label>Add a record<select value={kind === 'tooth' ? '' : kind} onChange={(event) => { setKind(event.target.value); setOriginal(null) }}>
        <option value="">Choose a record type</option>{Object.entries(recordNames).filter(([key]) => key !== 'tooth')
          .map(([key, label]) => <option key={key} value={key}>{label}</option>)}
      </select></label>}
      {admin && kind && <div id="clinical-editor"><RecordForm key={`${kind}-${original?.id || ''}-${kind === 'tooth' ? tooth : ''}`}
        kind={kind} tooth={tooth} original={original} patient={patient} busy={busy} run={run} done={done} records={records} /></div>}
      <label>Filter records<select value={filter} onChange={(event) => {
        setResult(null); setPage(0); setFilter(event.target.value)
      }}>
        <option value="">All record types</option>{Object.entries(recordNames).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
      </select></label>
      {!result ? <p role="status">Loading records…</p> : result.error ? <p role="alert">Could not load records.</p>
        : records.length ? records.map((record) => <RecordDetails key={record.id} record={record} records={records}
          patient={patient} admin={admin} busy={busy} run={run} edit={(item) => {
            setOriginal(item); setKind(item.kind)
            requestAnimationFrame(() => document.getElementById('clinical-editor')?.scrollIntoView())
          }} />) : <p>No records to display.</p>}
      {(page > 0 || records.length === 50) && <div className="actions">
        <button disabled={!page} onClick={() => { setResult(null); setPage(page - 1) }}>Previous records</button>
        <button disabled={records.length < 50} onClick={() => { setResult(null); setPage(page + 1) }}>Next records</button>
      </div>}
    </section>}
    {(!admin && !action || isBilling) && <InvoiceDesk patient={patient} admin={admin} run={run} busy={busy} revision={revision} create={action === 'invoice'} />}
    {(!admin && !action || action === 'correction') && <CorrectionRequests patient={patient} admin={admin} run={run} busy={busy} revision={revision} />}
  </>
}

export default function ClinicRecords({ admin, userId, accounts, run, busy, revision }) {
  const [params] = useSearchParams()
  const navigate = useNavigate()
  const selectedId = params.get('chart')
  const visitId = admin && params.get('visit')
  const requestedAction = params.get('action') || ''
  const action = admin || ['prescription', 'treatment', 'billing'].includes(requestedAction) ? requestedAction : ''
  const [query, setQuery] = useState('')
  const [page, setPage] = useState(0)
  const ownersOnly = !admin
  const [result, setResult] = useState(null)
  useEffect(() => {
    let active = true
    const load = async () => {
      let request = supabase.from('clinic_patients').select(patientColumns, { count: 'exact' }).order('name').order('id')
      if (ownersOnly) request = request.eq('account_id', userId)
      if (selectedId) request = request.eq('id', selectedId)
      else if (query.trim()) {
        const search = query.trim().replace(/[^\p{L}\p{N} +_-]/gu, '')
        if (search) request = /^[0-9a-f-]{36}$/i.test(search) ? request.eq('id', search)
          : request.or(`name.ilike.%${search}%,phone.ilike.%${search}%`)
      }
      const response = await request.range(selectedId ? 0 : page * 25, selectedId ? 0 : page * 25 + 24)
      if (active) setResult({ ...response, selectedId, query, page })
    }
    load()
    return () => { active = false }
  }, [userId, ownersOnly, revision, query, page, selectedId])
  const current = result?.selectedId === selectedId && result?.query === query && result?.page === page ? result : null
  const base = admin ? '/doctor' : '/portal'
  if (selectedId) return <>
    <Link to={`${base}?view=records${action ? `&action=${action}` : ''}`}>Back to patient charts</Link>
    {!current ? <p role="status">Loading chart…</p> : current.error || !current.data[0]
      ? <p role="alert">Patient chart unavailable.</p>
      : <ClinicalChart key={selectedId + action} patient={current.data[0]} accounts={accounts} admin={admin} run={run} busy={busy} revision={revision} action={action} />}
  </>
  return <section className="panel">
    <h2>{visitId ? 'Link appointment to a chart' : action && action !== 'new' ? 'Choose a patient' : admin ? 'Patient charts' : 'Shared patient charts'}</h2>
    {visitId && <p>Verify the person who attended before assigning a chart to this appointment.</p>}
    {admin ? <><p>Create a chart for each person receiving care. Link an account only after verifying the patient or guardian’s authority.</p>
      <details className="clinical-entry" open={action === 'new' || undefined}><summary>New patient chart</summary><ChartForm accounts={accounts} run={run} busy={busy} /></details>
      <Link to="/doctor?view=patients">Manage registered portal accounts</Link></>
      : <p>Your doctor can share records for you or dependents after verifying access at the clinic.</p>}
    <label>Find a chart<input type="search" placeholder="Name, phone or patient ID" value={query} onChange={(event) => {
      setQuery(event.target.value); setPage(0)
    }} /></label>
    {!current ? <p role="status">Loading charts…</p> : current.error ? <p role="alert">Could not load patient charts.</p>
      : current.data.length ? <ul className="schedule-list">{current.data.map((patient) =>
        <li key={patient.id}><div><strong>{patient.name}</strong>{admin && <p>{patient.phone || 'Phone unavailable'}</p>}</div>
          {visitId ? <button disabled={busy} onClick={async () => {
            if (window.confirm(`Link this appointment to the chart for ${patient.name}?`)) {
              if (await run(() => supabase.rpc('link_clinic_visit', { p_visit: visitId, p_chart: patient.id }), 'Appointment linked.')) {
                navigate(`${base}?view=records&chart=${patient.id}${action ? `&action=${action}` : ''}`)
              }
            }
          }}>Link chart</button> : <Link className="button" to={`${base}?view=records&chart=${patient.id}${action && action !== 'new' ? `&action=${action}` : ''}`}>
            {action && action !== 'new' ? 'Select patient' : 'Open chart'}</Link>}</li>)}</ul>
        : <p>No patient charts found.</p>}
    {!!current && current.count > 25 && <div className="actions">
      <button disabled={!page} onClick={() => setPage(page - 1)}>Previous</button>
      <button disabled={(page + 1) * 25 >= current.count} onClick={() => setPage(page + 1)}>Next</button>
    </div>}
  </section>
}
