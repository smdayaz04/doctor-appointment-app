import { Link } from 'react-router-dom'
import { doctorHelp } from './doctorHelpContent'

export default function DoctorHelp() {
  return <section className="panel clinic-help">
    <h2>How to run the clinic</h2>
    <p>Choose a task for step-by-step instructions.</p>
    <button type="button" onClick={() => window.print()}>Print this guide</button>
    {doctorHelp.map(([title, href, purpose, steps, reminder]) =>
      <details key={title} className="clinical-entry"><summary>{title}</summary>
        <div className="help-detail"><p>{purpose}</p><ol>{steps.map((step) => <li key={step}>{step}</li>)}</ol>
          <p><strong>Remember</strong> · {reminder}</p>
          {href && <Link to={href}>Open {title.toLowerCase()}</Link>}
        </div>
      </details>)}
  </section>
}
