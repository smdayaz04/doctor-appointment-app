import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import molar from './assets/porcelain-molar.jpg'
import { clinic, doctor, googleListing, googleMapEmbed, maps } from './clinicDetails'
import { supabase } from './clinicClient'
import ClinicHoursList from './ClinicHoursList'
import PortalDrawer from './PortalDrawer'


const services = [
  ['Check-ups & preventive care', 'Book a routine check-up or discuss cleaning and preventive care.'],
  ['Cosmetic dentistry', 'Discuss your options for teeth whitening and other cosmetic treatments.'],
  ['Braces & dental implants', 'Book a consultation to ask about alignment or replacing a missing tooth.'],
]

const faqs = [
  ['How do I book an appointment?', 'Select Book an appointment and log in. Choose an available date and time, enter the patient’s name and reason for the visit, then request the appointment. Check My appointments for confirmation.'],
  ['Can I book for today?', 'Yes. If a slot is still available today, you can reserve it after signing in.'],
  ['Can I cancel or reschedule online?', 'Yes. Use the same login method and open My appointments. You can cancel an upcoming booking or request a new time for the doctor to approve.'],
  ['Where can I check the doctor’s availability?', 'Sign in on the appointment booking page to see the doctor’s current status, clinic hours, and available appointment times.'],
  ['How do I find the clinic?', 'Use Get directions to open the clinic listing in Google Maps. The clinic is in Salala Nagar, Santosh Nagar, Hyderabad.'],
]

function VisitHours() {
  const [hours, setHours] = useState(null)
  useEffect(() => {
    if (!supabase) return
    let active = true
    supabase.rpc('clinic_public_hours').then(({ data }) => {
      if (active && data) setHours(data)
    })
    return () => { active = false }
  }, [])
  if (!hours) return <p>See the latest hours on the clinic’s Google Maps listing.</p>
  if (hours.length === 0) return <p>Contact the clinic for opening hours.</p>
  return <details className="visit-actions">
    <summary>Opening hours (IST)</summary>
    <ClinicHoursList hours={hours} />
  </details>
}

export function SiteHeader({ portal = false }) {
  function links(close) {
    return <>
      {!portal && <><a href="#care" onClick={close}>Dental care</a><a href="#about" onClick={close}>About the clinic</a>
        <a href="#doctor" onClick={close}>Our doctor</a><a href="#faq" onClick={close}>FAQs</a></>}
      <a href={portal ? maps : '#visit'} onClick={close}>Directions</a>
      {!portal && <Link to="/portal" onClick={close}>Patient sign-in</Link>}
      {portal && <Link to="/" onClick={close}>Clinic website</Link>}
    </>
  }
  return (
    <header className="site-header"><div className="wrap site-nav">
      <Link className="brand" to="/">
        <img className="brand-mark" src="/clinic-192.png" width="40" height="40" alt="" />
        <span>{clinic}</span>
      </Link>
      <nav className="site-desktop-links" aria-label="Main navigation">{links()}</nav>
      <div className="site-header-actions">
        {!portal && <Link className="button nav-action" to="/portal">Book appointment</Link>}
        <PortalDrawer className="site-mobile-trigger" label="Open website navigation" title="Website navigation" marker="Menu">
          {(close) => <nav className="drawer-nav" aria-label="Main navigation">{links(close)}</nav>}
        </PortalDrawer>
      </div>
    </div></header>
  )
}

export function SiteFooter() {
  return (
    <footer className="site-footer"><div className="wrap footer-content">
      <section>
        <h2>Contact the clinic</h2>
        <p>Sri Nagar Colony, Salala Nagar<br />Santosh Nagar, Hyderabad 500059</p>
        <a href={maps} target="_blank" rel="noreferrer">Get directions ↗</a>
      </section>
      <nav aria-label="Footer navigation">
        <h2>Quick links</h2>
        <Link to="/">Home</Link>
        <Link to="/#about">About the clinic</Link>
        <Link to="/#doctor">Our doctor</Link>
        <Link to="/portal">Book an appointment</Link>
        <Link to="/doctor">Doctor sign-in</Link>
        <Link to="/privacy">Patient privacy notice</Link>
        <Link to="/terms">Online booking terms</Link>
      </nav>
      <section>
        <h2>Website creator</h2>
        <p>Website created by <strong>Shaik Mohammed Ayaz</strong></p>
        <div className="creator-contact">
          <span>Contact</span>
          <a href="mailto:smdayaz04@gmail.com" aria-label="Email Shaik Mohammed Ayaz" title="Email">
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <rect x="3" y="5" width="18" height="14" rx="2" />
              <path d="m4 7 8 6 8-6" />
            </svg>
          </a>
          <a href="https://wa.me/919491937949" target="_blank" rel="noreferrer" aria-label="Message Shaik Mohammed Ayaz on WhatsApp" title="WhatsApp">
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="M21 11.5a9 9 0 0 1-13.4 7.9L3 21l1.5-4.6A9 9 0 1 1 21 11.5Z" />
              <path d="M8.4 7.9c-.6.4-.7 1.3-.2 2.3a8 8 0 0 0 4.6 4.6c1 .4 2 .3 2.3-.3l.4-.7-2.2-1.2-.7.8a5.5 5.5 0 0 1-2.8-2.8l.8-.7-1.2-2.2Z" />
            </svg>
          </a>
        </div>
      </section>
      <p className="footer-copyright">© {clinic}</p>
    </div></footer>
  )
}

export default function ClinicSite() {
  return (
    <>
      <SiteHeader />
      <main className="clinic-public">
        <section className="public-hero"><div className="wrap public-hero-grid">
          <div className="hero-copy">
            <p className="eyebrow">Dental clinic in Santosh Nagar</p>
            <h1>A healthier smile starts with a visit.</h1>
            <p>Book a dental check-up or talk through your treatment options with {doctor} in Hyderabad.</p>
            <div className="actions">
              <Link className="button primary" to="/portal">Book an appointment <span aria-hidden="true">↗</span></Link>
              <a className="button secondary" href="#visit">Get directions</a>
            </div>
          </div>
          <figure className="hero-photo">
            <img src={molar} alt="Illustration of a porcelain molar suspended inside a glass cube" fetchPriority="high" />
          </figure>
        </div></section>

        <section className="wrap content-section services-section" id="care">
          <div className="services-heading"><div><p className="eyebrow">Dental services</p><h2>How we can help</h2></div>
            <Link to="/portal">Book a dental consultation <span aria-hidden="true">↗</span></Link></div>
          <div className="services-grid">{services.map(([title, description]) => (
            <article className="service-card" key={title}><h3>{title}</h3><p>{description}</p></article>
          ))}</div>
        </section>

        <section className="clinic-visit-guide" aria-labelledby="visit-guide-title">
          <div className="wrap clinic-visit-guide-inner">
            <div><h2 id="visit-guide-title">Plan your visit with confidence</h2>
              <p>Choose an available time, tell us what brings you in, and check your portal for confirmation from the clinic.</p></div>
            <Link className="button primary" to="/portal">Book an appointment <span aria-hidden="true">↗</span></Link>
          </div>
        </section>

        <section className="wrap content-section clinic-overview" id="about">
          <div className="clinic-overview-copy">
            <h2>About the clinic</h2>
            <p>{clinic} is in Salala Nagar, Santosh Nagar, Hyderabad. You can book a routine check-up or a dental consultation with {doctor}.</p>
            <div className="clinic-rating">
              <strong>5.0 <span aria-hidden="true">★</span><span className="rating-scale"> / 5</span></strong>
              <div><strong>190 Google reviews</strong><p>Snapshot from 30 November 2026</p></div>
            </div>
            <a className="button secondary" href={googleListing} target="_blank" rel="noreferrer">View clinic photos and reviews <span aria-hidden="true">↗</span></a>
          </div>
          <iframe className="clinic-map" src={googleMapEmbed} title="Dr. Fiaz Dental Clinic on Google Maps"
            loading="lazy" referrerPolicy="strict-origin-when-cross-origin" allowFullScreen />
        </section>

        <section className="doctor-section" id="doctor"><div className="wrap doctor-grid">
          <div><p className="eyebrow">Our doctor</p><h2>{doctor}</h2></div>
          <div><p>Book a dental check-up or a consultation with {doctor}. When you make your appointment, tell us what brings you in so the doctor can see your reason for visiting.</p>
            <Link to="/portal" className="text-link">Book an appointment <span aria-hidden="true">↗</span></Link>
          </div>
        </div></section>

        <section className="wrap content-section faq-grid" id="faq">
          <div><p className="eyebrow">FAQs</p><h2>Before your visit</h2></div>
          <div className="faq-list">{faqs.map(([question, answer]) => (
            <details key={question}><summary>{question}</summary><p>{answer}</p></details>
          ))}</div>
        </section>

        <section className="wrap visit-section" id="visit"><div className="visit-card">
          <div><p className="eyebrow">Visit the clinic</p><h2>Find us in Santosh Nagar</h2>
            <address>Sri Nagar Colony, Salala Nagar, Santosh Nagar<br />Hyderabad, Telangana 500059</address>
            <VisitHours />
          </div>
          <a className="button secondary" href={maps} target="_blank" rel="noreferrer">Open Google Maps <span aria-hidden="true">↗</span></a>
        </div></section>
      </main>
      <SiteFooter />
    </>
  )
}
