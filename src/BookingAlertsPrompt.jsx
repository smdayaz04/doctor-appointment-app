import { useEffect, useRef, useState } from 'react'
import { enableClinicAlerts, pushKey, supportsClinicPush } from './clinicPush'

export default function BookingAlertsPrompt({ userId, onClose }) {
  const dialog = useRef(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const pushAvailable = Boolean(pushKey) && supportsClinicPush()
  const supported = Boolean(globalThis.Notification)
  useEffect(() => { dialog.current.showModal() }, [])
  async function enable() {
    setBusy(true)
    setError('')
    try {
      await enableClinicAlerts(userId)
      dialog.current.close()
    } catch (failure) {
      setError(failure.message || 'Could not enable alerts.')
    } finally {
      setBusy(false)
    }
  }
  return <dialog className="clinic-document booking-alerts-prompt" ref={dialog} onClose={onClose}
    aria-labelledby="booking-alerts-title">
    <h2 id="booking-alerts-title">Stay up to date with your appointment</h2>
    <p>Your request was sent. Turn on notifications for updates from the clinic.</p>
    <p>{!supported ? 'This browser does not support alerts here. You can still check Notifications in the portal.'
      : pushAvailable ? 'Updates can reach this device when the portal is closed.'
        : 'Browser alerts work while the portal is open. You can always check Notifications in the portal.'}</p>
    {error && <p role="alert" className="feedback error">{error}</p>}
    <div className="actions">
      {supported && <button className="primary" type="button" disabled={busy} onClick={enable}>
        {busy ? 'Enabling…' : 'Enable notifications'}
      </button>}
      <button type="button" disabled={busy} onClick={() => dialog.current.close()}>Maybe later</button>
    </div>
  </dialog>
}
