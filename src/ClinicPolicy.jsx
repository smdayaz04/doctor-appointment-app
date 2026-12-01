import { Link } from 'react-router-dom'
import { SiteFooter, SiteHeader } from './ClinicSite'
import { clinic, maps } from './clinicDetails'

export default function ClinicPolicy({ terms = false }) {
  return <><SiteHeader portal />
    <main className="wrap policy-page">
      <h1>{terms ? 'Online booking terms' : 'Patient privacy notice'}</h1>
      {terms ? <>
        <h2>Booking and changes</h2>
        <p>An online request reserves the selected slot while the clinic reviews it. Check My appointments for confirmation. If you request a new time, plan for the original time until the clinic approves the change.</p>
        <h2>Before your visit</h2>
        <p>Use your own account and enter the details of the person who will attend. Upcoming bookings can be cancelled in My appointments. Contact the clinic directly for changes that the portal cannot handle.</p>
        <h2>Online care and payments</h2>
        <p>The portal handles appointments and shared clinic records. For an urgent concern, contact the clinic or seek in-person care. The clinic records payments it receives and makes shared invoices and receipts available in the portal.</p>
      </> : <>
        <h2>Information the clinic uses</h2>
        <p>{clinic} uses your sign-in details, appointment information and contact details to manage visits. The doctor may keep clinical notes, reports, prescriptions, treatment plans and billing records for the people receiving care.</p>
        <h2>Who can see your records</h2>
        <p>The doctor can access clinic records. A patient or verified guardian can access records the doctor releases to their account. Use a trusted device and sign out when you finish.</p>
        <h2>Access and corrections</h2>
        <p>In the portal, use Account settings to update or export your account details. Open Records and billing to download shared data or submit a correction request from the patient’s chart. Contact the clinic for other access requests or privacy questions.</p>
        <h2>Sign-in, maps and reminders</h2>
        <p>The website uses Supabase for sign-in and record storage, and offers Google sign-in. Public directions and maps use Google Maps. Optional device notifications can be managed from the portal.</p>
      </>}
      <h2>Contact the clinic</h2>
      <p>Sri Nagar Colony, Salala Nagar, Santosh Nagar, Hyderabad, Telangana 500059.</p>
      <div className="actions"><a className="button" href={maps} target="_blank" rel="noreferrer">Clinic listing and directions</a>
        <Link to={terms ? '/privacy' : '/terms'}>{terms ? 'Privacy notice' : 'Booking terms'}</Link></div>
    </main><SiteFooter /></>
}
