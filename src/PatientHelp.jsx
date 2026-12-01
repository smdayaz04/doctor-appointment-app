import { Link } from 'react-router-dom'

const steps = [
  ['Sign in or create an account', 'Use Google or continue with email. Enter the account holder’s name and age if asked. Return with the same login method to see your appointments.'],
  ['Request an appointment', 'Choose a date and an available time. Select who is visiting, check their details and enter the reason for the visit. Review your details and submit the request.'],
  ['Check the clinic’s response', 'Open My appointments. A pending request still needs approval. Check Notifications for confirmation, cancellation or a change of time.'],
  ['Change or cancel a visit', 'Open the appointment and use the options shown. A requested time change may need approval from the clinic.'],
  ['Find your records and bills', 'Open Records and billing to see prescriptions, treatment updates, invoices and recorded payments shared with your account.'],
  ['Manage your account and sign out', 'Open Profile and account settings to update your details. Select Sign out when you finish, especially on a shared device.'],
]

export default function PatientHelp() {
  return <section className="panel clinic-help" aria-label="Patient user guide">
    <p>Use this guide to book a visit and find updates from the clinic.</p>
    <ol>{steps.map(([title, description]) => <li key={title}><h2>{title}</h2><p>{description}</p></li>)}</ol>
    <div className="actions"><Link className="button primary" to="/portal#booking">Book appointment</Link>
      <button type="button" onClick={() => window.print()}>Print guide</button></div>
  </section>
}
