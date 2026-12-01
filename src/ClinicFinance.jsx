import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { supabase } from './clinicClient'
import { clinicDay, downloadFile } from './clinicFormatting'
import { PrintDocument } from './ClinicDocuments'

const money = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' })
const rupees = (paise) => money.format(Number(paise) / 100)
const paise = (value) => Math.round(Number(value) * 100)

function InvoiceForm({ patient, run, busy, open }) {
  const [items, setItems] = useState(1)
  return <details className="clinical-entry" open={open || undefined}><summary>Create an invoice</summary>
    <form onSubmit={async (event) => {
      event.preventDefault()
      const form = event.currentTarget
      const fd = new FormData(form)
      const payload = Array.from({ length: items }, (_, index) => ({
        label: fd.get(`item-${index}`).trim(), amount: paise(fd.get(`amount-${index}`)),
      }))
      if (await run(() => supabase.rpc('issue_clinic_invoice', {
        p_patient: patient.id, p_items: payload, p_discount: paise(fd.get('discount')), p_reason: fd.get('reason'),
      }), 'Invoice issued.')) { form.reset(); setItems(1); form.closest('details').open = false }
    }}>
      {Array.from({ length: items }, (_, index) => <fieldset key={index}><legend>Item {index + 1}</legend>
        <div className="clinic-fields">
          <label>Description<input name={`item-${index}`} required maxLength={150} /></label>
          <label>Amount (INR)<input name={`amount-${index}`} type="number" required step=".01" min=".01" max="1000000" /></label>
        </div>
      </fieldset>)}
      <div className="actions"><button type="button" disabled={items >= 30} onClick={() => setItems(items + 1)}>Add item</button>
        <button type="button" disabled={items <= 1} onClick={() => setItems(items - 1)}>Remove last item</button></div>
      <div className="clinic-fields">
        <label>Discount (INR)<input name="discount" type="number" step=".01" min="0" defaultValue="0" /></label>
        <label>Discount reason<input maxLength={300} name="reason" /></label>
      </div>
      <button className="primary" disabled={busy}>Issue invoice</button>
    </form>
  </details>
}

function Invoice({ invoice, patient, admin, run, busy }) {
  const payments = invoice.clinic_payments
  const received = payments.reduce((sum, item) => sum + Number(item.amount), 0)
  const total = invoice.subtotal - invoice.discount
  const due = total - received
  const lineItems = <table className="clinic-table"><thead><tr><th>Item</th><th>Charge</th></tr></thead>
    <tbody>{invoice.items.map((item, index) => <tr key={index}><td>{item.label}</td><td>{rupees(item.amount)}</td></tr>)}</tbody>
    <tfoot><tr><th>Subtotal</th><td>{rupees(invoice.subtotal)}</td></tr>
      {invoice.discount > 0 && <tr><th>Discount · {invoice.discount_reason}</th><td>{rupees(invoice.discount)}</td></tr>}
      <tr><th>Total</th><td>{rupees(total)}</td></tr><tr><th>Received</th><td>{rupees(received)}</td></tr>
      <tr><th>Outstanding</th><td>{rupees(due)}</td></tr></tfoot></table>
  return <details className="clinical-entry">
    <summary><strong>Invoice {clinicDay(new Date(invoice.created_at))}</strong>
      <span>{due === 0 ? 'Paid' : received ? 'Part paid' : 'Unpaid'} · {rupees(due)} outstanding</span></summary>
    <p>Invoice ID · {invoice.id}</p>
    {lineItems}
    <div className="actions">
      <PrintDocument title="Invoice"><p>{patient.name} · {clinicDay(new Date(invoice.created_at))}</p>
        <p>Invoice ID · {invoice.id}</p>{lineItems}</PrintDocument>
      {admin && (patient.account_id || invoice.shared) && <button disabled={busy} onClick={() => {
        if (invoice.shared || window.confirm('Release this invoice to the verified portal account?')) {
          run(() => supabase.from('clinic_invoices').update({ shared: !invoice.shared }).eq('id', invoice.id),
            invoice.shared ? 'Invoice hidden from portal.' : 'Invoice released.')
        }
      }}>{invoice.shared ? 'Hide from portal' : 'Release invoice'}</button>}
    </div>
    {payments.length > 0 && <><h3>Receipts</h3><ul className="schedule-list">
      {payments.map((payment) => <li key={payment.id}><div><strong>{rupees(payment.amount)} · {payment.method}</strong>
        <p>{clinicDay(new Date(payment.created_at))}</p></div>
        <PrintDocument title="Payment receipt"><p>{patient.name} · {clinicDay(new Date(payment.created_at))}</p>
          <p>{rupees(payment.amount)} received by {payment.method}</p><p>Invoice ID · {invoice.id}</p><p>Receipt ID · {payment.id}</p>
        </PrintDocument></li>)}</ul></>}
    {admin && due > 0 && <form onSubmit={async (event) => {
      event.preventDefault()
      const form = event.currentTarget
      const fd = new FormData(form)
      if (await run(() => supabase.rpc('record_clinic_payment', {
        p_invoice: invoice.id, p_amount: paise(fd.get('amount')), p_method: fd.get('method'),
      }), 'Payment recorded.')) form.reset()
    }}>
      <div className="clinic-fields"><label>Amount received (INR)<input name="amount" type="number" required min=".01" step=".01" max={due / 100} /></label>
        <label>Payment method<select name="method" required>
          {['Cash', 'UPI', 'Bank transfer', 'Card'].map((method) => <option key={method}>{method}</option>)}
        </select></label></div><button disabled={busy}>Record payment</button>
    </form>}
  </details>
}

export function InvoiceDesk({ patient, admin, run, busy, revision, create = false }) {
  const [data, setData] = useState(null)
  const [page, setPage] = useState(0)
  useEffect(() => {
    let active = true
    supabase.from('clinic_invoices').select('*,clinic_payments(*)', { count: 'exact' }).eq('patient_id', patient.id)
      .order('created_at', { ascending: false }).order('id').range(page * 20, page * 20 + 19).then((result) => {
        if (active) setData(result)
      })
    return () => { active = false }
  }, [patient.id, page, revision])
  return <section className="panel"><h2>Billing and receipts</h2>
    {admin && <InvoiceForm patient={patient} run={run} busy={busy} open={create} />}
    {!data ? <p role="status">Loading invoices…</p> : data.error ? <p role="alert">Could not load invoices.</p>
      : data.data.length ? data.data.map((invoice) =>
        <Invoice key={invoice.id} invoice={invoice} patient={patient} admin={admin} run={run} busy={busy} />) : <p>No invoices to display.</p>}
    {!!data && data.count > 20 && <div className="actions">
      <button disabled={!page} onClick={() => { setData(null); setPage(page - 1) }}>Previous invoices</button>
      <button disabled={(page + 1) * 20 >= data.count} onClick={() => { setData(null); setPage(page + 1) }}>Next invoices</button>
    </div>}
  </section>
}

function AuditHistory({ revision }) {
  const [open, setOpen] = useState(false)
  const [page, setPage] = useState(0)
  const [result, setResult] = useState(null)
  useEffect(() => {
    if (!open) return
    let active = true
    supabase.from('clinic_audit').select('id,actor_id,action,entity,record_id,occurred_at')
      .order('id', { ascending: false }).range(page * 20, page * 20 + 19)
      .then((response) => { if (active) setResult(response) })
    return () => { active = false }
  }, [open, page, revision])
  const format = new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short' })
  return <details className="clinical-entry" onToggle={(event) => setOpen(event.currentTarget.open)}>
    <summary>Audit history</summary>
    {open && (!result ? <p role="status">Loading audit history…</p> : result.error ? <p role="alert">Could not load audit history.</p>
      : result.data.length ? <ul className="compact-list">{result.data.map((entry) =>
        <li key={entry.id}><strong>{entry.action} · {entry.entity.replace(/^clinic_/, '').replaceAll('_', ' ')}</strong>
          <p>{format.format(new Date(entry.occurred_at))} IST · Record {entry.record_id}
            {entry.actor_id ? ` · Account ${entry.actor_id}` : ' · System'}</p></li>)}</ul> : <p>No audit events on this page.</p>)}
    {open && result?.data && (page > 0 || result.data.length === 20) && <div className="actions">
      <button disabled={!page} onClick={() => { setResult(null); setPage(page - 1) }}>Newer activity</button>
      <button disabled={result.data.length < 20} onClick={() => { setResult(null); setPage(page + 1) }}>Older activity</button>
    </div>}
  </details>
}

export function ClinicReports({ run, busy, revision }) {
  const [range, setRange] = useState(() => ({ start: `${clinicDay().slice(0, 7)}-01`, end: clinicDay() }))
  const [response, setResponse] = useState(null)
  useEffect(() => {
    let active = true
    const bounds = { p_start: range.start, p_end: range.end }
    Promise.all([supabase.rpc('clinic_period_report', bounds), supabase.rpc('clinic_followup_stats', bounds),
      supabase.rpc('clinic_collection_trend', bounds)])
      .then(([result, followups, trend]) => {
        if (active) setResponse({
          error: result.error || followups.error,
          data: result.data && followups.data && { ...result.data, followups: followups.data?.due, followupCompletion: followups.data?.completion },
          trend,
        })
      })
    return () => { active = false }
  }, [range, revision])
  const report = response?.data
  const metrics = report ? [
    ['Appointments', report.appointments], ['New accounts', report.new_accounts], ['First-time booking accounts', report.new_patients],
    ['Returning booking accounts', report.returning], ['Attendance', `${report.attendance}%`], ['Cancellation rate', `${report.cancellation}%`],
    ['Follow-up completion', `${report.followupCompletion}%`], ['No-show rate', `${report.no_show}%`], ['Collected', rupees(report.revenue)], ['Expenses', rupees(report.expenses)],
    ['Outstanding across all invoices', rupees(report.outstanding)], ['Invoices with a balance', report.unpaid],
  ] : []
  return <section className="panel">
    <h2>Clinic reports</h2>
    <p>Choose a date range. Collections use recorded payment dates. Attendance uses completed visits and no-shows.</p>
    <form onSubmit={(event) => {
      event.preventDefault()
      const fd = new FormData(event.currentTarget)
      setResponse(null)
      setRange({ start: fd.get('start'), end: fd.get('end') })
    }}><div className="clinic-fields"><label>From<input name="start" type="date" defaultValue={range.start} required /></label>
      <label>Through<input name="end" type="date" defaultValue={range.end} required /></label></div><button>Update report</button></form>
    {!response ? <p role="status">Loading report…</p> : response.error ? <p role="alert">Could not load this date range. Choose up to 366 days.</p> : <>
      <div className="clinic-metrics">{metrics.map(([label, value]) => <div key={label}><strong>{value}</strong><span>{label}</span></div>)}</div>
      <p>Collections are recorded payments. Outstanding balances are unpaid invoice amounts. Expenses are recorded separately.</p>
      {response.trend.error ? <p role="alert">Daily trends are unavailable.</p> : <ReportTrends rows={response.trend.data} />}
      <div className="actions"><button onClick={() => {
        const rows = [['Metric', 'Value'], ...metrics, ['Period start', range.start], ['Period end', range.end]]
        const csv = rows.map((row) => row.map((value) => `"${String(value).replaceAll('"', '""')}"`).join(',')).join('\r\n')
        downloadFile(`clinic-report-${range.start}-${range.end}.csv`, new Blob(['\ufeff', csv], { type: 'text/csv;charset=utf-8' }))
      }}>Export summary CSV</button></div>
      <h3>Follow-ups due today</h3>
      {report.followups.length ? <ul className="compact-list">{report.followups.map((item) =>
        <li key={item.id}><Link to={`/doctor?view=records&chart=${item.patient_id}`}>{item.patient} · {item.title}</Link></li>)}</ul> : <p>No finalized follow-ups are due today.</p>}
      <h3>Treatment plans added in this period</h3>
      {report.treatments.length ? <ul className="compact-list">{report.treatments.map((item) =>
        <li key={item.title}>{item.title} · {item.count}</li>)}</ul> : <p>No treatment plans in this period.</p>}
      <h3>Recent private feedback</h3>
      {report.feedback.length ? <ul className="compact-list">{report.feedback.map((item) =>
        <li key={item.id}>{item.rating} / 5 · {item.comments || 'No comments'}</li>)}</ul> : <p>No patient feedback yet.</p>}
    </>}
    <h3>Record an expense</h3>
    <form onSubmit={async (event) => {
      event.preventDefault()
      const form = event.currentTarget
      const values = Object.fromEntries(new FormData(form))
      if (await run(() => supabase.from('clinic_expenses').insert({ ...values, amount: paise(values.amount) }), 'Expense recorded.')) form.reset()
    }}>
      <div className="clinic-fields"><label>Description<input name="description" required maxLength={200} /></label>
        <label>Amount (INR)<input name="amount" type="number" min=".01" max="1000000" step=".01" required /></label>
        <label>Paid on<input name="spent_on" type="date" max={clinicDay()} defaultValue={clinicDay()} required /></label></div>
      <button disabled={busy}>Save expense</button>
    </form>
    <AuditHistory revision={revision} />
  </section>
}

function ReportTrends({ rows }) {
  const size = Math.max(1, Math.ceil(rows.length / 14))
  const groups = []
  for (let index = 0; index < rows.length; index += size) {
    const block = rows.slice(index, index + size)
    groups.push({ day: block[0].day, end: block.at(-1).day,
      visits: block.reduce((total, row) => total + Number(row.appointments), 0),
      payments: block.reduce((total, row) => total + Number(row.collections), 0) })
  }
  return <section className="finance-trends" aria-label="Trends in this period">
    {[['visits', 'Appointment trend'], ['payments', 'Collections trend']].map(([field, label]) => {
      const max = Math.max(1, ...groups.map((row) => row[field]))
      return <div key={field}><h3>{label}</h3>
        {!groups.some((row) => row[field]) ? <p>No activity during this period.</p> : <ul className="trend-bars">{groups.map((row) =>
          <li key={row.day} title={`${row.day} to ${row.end} · ${field === 'payments' ? rupees(row[field]) : row[field]}`}>
            <span style={{ '--trend-level': `${row[field] / max * 100}%` }}></span>
          </li>)}</ul>}
      </div>
    })}
    <details><summary>View daily totals</summary>
      <div className="report-table"><table className="clinic-table"><thead><tr><th>Date</th><th>Appointments</th><th>Collections</th></tr></thead>
        <tbody>{rows.map((row) => <tr key={row.day}><td>{row.day}</td><td>{row.appointments}</td><td>{rupees(row.collections)}</td></tr>)}</tbody>
      </table></div>
    </details>
  </section>
}

function SupplyForm({ item, run, busy }) {
  return <form onSubmit={async (event) => {
    event.preventDefault()
    const form = event.currentTarget
    const values = Object.fromEntries([...new FormData(form)].map(([key, value]) => [key, value.trim() || null]))
    values.minimum = Number(values.minimum)
    const request = () => item ? supabase.from('clinic_inventory').update(values).eq('id', item.id)
      : supabase.from('clinic_inventory').insert(values)
    if (await run(request, item ? 'Supply updated.' : 'Supply added.') && !item) form.reset()
  }}>
    <div className="clinic-fields">
      <label>Name<input required name="name" maxLength={150} defaultValue={item?.name} /></label>
      <label>Category<input name="category" maxLength={100} defaultValue={item?.category} /></label>
      <label>Stock unit<input required name="unit" maxLength={30} defaultValue={item?.unit || 'items'} placeholder="items, boxes, packs" /></label>
      <label>Minimum stock<input name="minimum" type="number" min="0" step="1" defaultValue={item?.minimum ?? 0} required /></label>
      <label>Purchased on<input name="purchased_on" type="date" defaultValue={item?.purchased_on || ''} /></label>
      <label>Expiry date<input name="expires_on" type="date" defaultValue={item?.expires_on || ''} /></label>
      <label>Supplier<input name="supplier" maxLength={200} defaultValue={item?.supplier} /></label>
    </div><button disabled={busy}>{item ? 'Save details' : 'Add supply'}</button>
  </form>
}

function StockHistory({ item, revision }) {
  const [response, setResponse] = useState(null)
  const [page, setPage] = useState(0)
  useEffect(() => {
    let active = true
    supabase.from('clinic_stock_log').select('id,adjustment,reason,created_at')
      .eq('item_id', item.id).order('created_at', { ascending: false }).order('id').range(page * 10, page * 10 + 9)
      .then((result) => { if (active) setResponse(result) })
    return () => { active = false }
  }, [item.id, page, revision])
  if (!response) return <p role="status">Loading stock history…</p>
  if (response.error) return <p role="alert">Could not load stock history.</p>
  return <>{response.data.length ? <ul className="compact-list">{response.data.map((entry) => <li key={entry.id}>
    {clinicDay(new Date(entry.created_at))} · {entry.adjustment > 0 ? '+' : ''}{entry.adjustment} · {entry.reason}</li>)}</ul>
    : <p>No adjustments on this page.</p>}
    {(page > 0 || response.data.length === 10) && <div className="actions">
      <button disabled={!page} onClick={() => setPage(page - 1)}>Previous adjustments</button>
      <button disabled={response.data.length < 10} onClick={() => setPage(page + 1)}>Next adjustments</button>
    </div>}</>
}

export function ClinicInventory({ run, busy, revision }) {
  const [result, setResult] = useState(null)
  const [query, setQuery] = useState('')
  const [page, setPage] = useState(0)
  useEffect(() => {
    let active = true
    let request = supabase.from('clinic_inventory').select('*', { count: 'exact' }).order('name').order('id')
    if (query.trim()) request = request.ilike('name', `%${query.trim()}%`)
    request.range(page * 20, page * 20 + 19).then((response) => { if (active) setResult(response) })
    return () => { active = false }
  }, [query, page, revision])
  return <section className="panel"><h2>Inventory</h2>
    <details className="clinical-entry"><summary>New supply</summary><SupplyForm run={run} busy={busy} /></details>
    <label>Search supplies<input type="search" value={query} onChange={(event) => { setQuery(event.target.value); setPage(0) }} /></label>
    {!result ? <p role="status">Loading supplies…</p> : result.error ? <p role="alert">Could not load supplies.</p>
      : result.data.length ? result.data.map((item) => <details className="clinical-entry" key={item.id}>
        <summary><strong>{item.name}</strong><span>{item.quantity} {item.unit || 'items'} in stock{item.quantity <= item.minimum && ' · Low stock'}
          {item.expires_on && item.expires_on <= clinicDay() && ' · Check expiry'}</span></summary>
        <SupplyForm key={JSON.stringify(item)} item={item} run={run} busy={busy} />
        <h3>Adjust stock</h3>
        <form onSubmit={async (event) => {
          event.preventDefault()
          const form = event.currentTarget
          const values = new FormData(form)
          if (await run(() => supabase.rpc('adjust_clinic_stock', {
            p_item: item.id, p_adjustment: Number(values.get('quantity')), p_reason: values.get('reason'),
          }), 'Stock adjusted.')) form.reset()
        }}><div className="clinic-fields">
          <label>Units received (+) or used (−)<input name="quantity" type="number" required step="1" /></label>
          <label>Reason<input required name="reason" maxLength={200} /></label>
        </div><button disabled={busy}>Save adjustment</button></form>
        <h3>Stock history</h3><StockHistory item={item} revision={revision} />
      </details>) : <p>No supplies found.</p>}
    {!!result && result.count > 20 && <div className="actions"><button disabled={!page} onClick={() => setPage(page - 1)}>Previous</button>
      <button disabled={(page + 1) * 20 >= result.count} onClick={() => setPage(page + 1)}>Next</button></div>}
  </section>
}
