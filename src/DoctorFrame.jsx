import { Link, useLocation } from 'react-router-dom'
import { clinic } from './clinicDetails'
import PortalDrawer from './PortalDrawer'

const icons = {
  home: 'M3 10 12 3l9 7v10H3z M9 20v-7h6v7',
  calendar: 'M4 6h16v15H4z M4 10h16 M8 3v5 M16 3v5 M8 14h2m4 0h2m-8 3h2',
  people: 'M16 21v-2a4 4 0 0 0-4-4H7a4 4 0 0 0-4 4v2 M19 15a4 4 0 0 1 2 4v2 M13 7a3.5 3.5 0 1 1-7 0 3.5 3.5 0 0 1 7 0 M17 4a3.5 3.5 0 0 1 0 7',
  chart: 'M6 3h9l4 4v14H6z M14 3v5h5 M9 12h7m-7 4h7',
  plus: 'M12 5v14M5 12h14',
  clock: 'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0 M12 7v5l3 2',
  check: 'm5 12 4 4L19 6',
  wallet: 'M3 6h17v13H3z M3 6l13-3v3 M15 10h6v5h-6z',
  stock: 'm3 7 9-4 9 4v10l-9 4-9-4z M3 7l9 4 9-4m-9 4v10',
  report: 'M4 4v16h16 M8 16v-4m5 4V8m5 8v-6',
  bell: 'M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9 M10 21h4',
  settings: 'M4 7h16M4 17h16 M8 4v6m8 4v6',
  arrow: 'M4 12h15m-5-5 5 5-5 5',
  menu: 'M4 6h16M4 12h16M4 18h16',
}

export function DoctorIcon({ name }) {
  return <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor"
    strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round"><path d={icons[name]} /></svg>
}

const navigation = [
  ['Overview', [['home', 'Dashboard', '', '']]],
  ['Patient care', [['calendar', 'Appointments', 'appointments', ''],
  ['people', 'Patients', 'records', ''], ['chart', 'Consultations', 'records', 'consultation'],
  ['chart', 'Prescriptions', 'records', 'prescription'], ['chart', 'Treatment plans', 'records', 'treatment'],
  ['chart', 'Dental chart', 'records', 'dental']]],
  ['Clinic management', [['wallet', 'Billing & payments', 'balances', ''],
  ['clock', 'Follow-ups', 'followups', ''], ['stock', 'Inventory', 'inventory', '']]],
  ['Insights', [['report', 'Reports & analytics', 'reports', '']]],
  ['Settings and help', [['bell', 'Notifications', 'notifications', ''],
  ['settings', 'Clinic settings', 'hours', ''], ['chart', 'How to use', 'help', '']]],
]

function DoctorNavigation({ view, action, close }) {
  return <>
    {navigation.map(([group, links]) => <div className="doctor-nav-group" key={group}><span>{group}</span>
      {links.map(([icon, label, target, task]) => <Link key={label} onClick={close}
      aria-current={view === target && (target !== 'records' || action === task) ? 'page' : undefined}
      to={target ? `/doctor?view=${target}${task ? `&action=${task}` : ''}` : '/doctor'}>
      <DoctorIcon name={icon} /><span>{label}</span></Link>)}
    </div>)}
  </>
}

export default function DoctorFrame({ children, onSignOut, busy }) {
  const { search, hash } = useLocation()
  const params = new URLSearchParams(search)
  const view = params.get('view') ?? ({ '#appointments': 'appointments', '#notifications': 'notifications', '#availability': 'hours' }[hash] || '')
  const action = params.get('action') || ''
  return <div className="doctor-frame">
    <aside className="doctor-sidebar">
      <Link to="/doctor" className="doctor-brand"><img src="/clinic-192.png" alt="" width="36" height="36" />
        <span>{clinic}</span></Link>
      <nav className="doctor-nav" aria-label="Doctor workspace"><DoctorNavigation view={view} action={action} /></nav>
      <PortalDrawer className="doctor-mobile-trigger" label="Open clinic navigation" title="Clinic navigation"
        marker={<><DoctorIcon name="menu" /> Menu</>}>
        {(close) => <>
          <nav className="drawer-nav" aria-label="Doctor workspace">
            <DoctorNavigation view={view} action={action} close={close} />
            <Link to="/doctor?view=settings" onClick={close}>Profile and account settings</Link>
          </nav>
          <div className="drawer-footer"><button type="button" disabled={busy} onClick={() => { close(); onSignOut() }}>Sign out</button></div>
        </>}
      </PortalDrawer>
    </aside>
    {children}
  </div>
}
