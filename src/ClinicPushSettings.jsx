import { useEffect, useState } from 'react'
import { supabase } from './clinicClient'
import { clinicAlertsEnabled, enableClinicAlerts, existingClinicSubscription, pushKey, removeClinicPush, saveClinicPush, supportsClinicPush } from './clinicPush'

export default function ClinicPushSettings({ doctor, userId }) {
  const supported = supportsClinicPush()
  const [enabled, setEnabled] = useState(() => pushKey ? null : clinicAlertsEnabled(userId))
  const [availability, setAvailability] = useState(!doctor)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    if (!supported || !pushKey) return
    let active = true
    async function load() {
      try {
        const subscription = await existingClinicSubscription()
        const result = subscription
          ? await supabase.rpc('clinic_push_device_status', { p_endpoint: subscription.endpoint })
          : { data: null }
        if (result.error) throw result.error
        if (!active) return
        if (typeof result.data === 'boolean') setAvailability(result.data)
        setEnabled(typeof result.data === 'boolean')
      } catch {
        if (active) setError('Could not check this device’s notification settings.')
      }
    }
    load()
    return () => { active = false }
  }, [supported, userId])

  if (!pushKey) return <section className="clinic-push-settings" aria-label="Browser notifications">
    <h3>Browser notifications</h3>
    <p>Alerts appear while this portal is open. Updates are always available here.</p>
    {!doctor && globalThis.Notification && <button type="button" disabled={busy} onClick={async () => {
      setBusy(true)
      setError('')
      try {
        if (enabled) localStorage.removeItem(`clinic-alerts:${userId}`)
        else await enableClinicAlerts(userId)
        setEnabled(!enabled)
      } catch (failure) {
        setError(failure.message || 'Could not change browser alerts.')
      } finally {
        setBusy(false)
      }
    }}>{enabled ? 'Turn off browser alerts' : 'Enable browser alerts'}</button>}
    {error && <p role="alert">{error}</p>}
  </section>
  if (!supported) return <p>For iPhone or iPad, add this site to your Home Screen, then open it from there to enable alerts.</p>

  async function update(disable) {
    setBusy(true)
    setError('')
    try {
      if (disable) await removeClinicPush()
      else await saveClinicPush(availability)
      setEnabled(!disable)
    } catch (failure) {
      setError(failure.message || 'Could not update phone alerts. Please try again.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="clinic-push-settings" aria-label="Phone notifications">
      <h3>Phone notifications</h3>
      <p>{doctor ? 'Receive clinic appointment updates on this device.'
        : 'Receive booking updates and a reminder about one hour before your appointment.'}</p>
      {!doctor && <label className="show-password"><input type="checkbox" checked={availability} disabled={busy}
        onChange={(event) => setAvailability(event.target.checked)} /> Also alert me when the doctor becomes available</label>}
      <div className="actions">
        <button type="button" disabled={busy} onClick={() => update(false)}>
          {busy ? 'Saving…' : enabled ? 'Save alert preferences' : 'Enable phone alerts'}
        </button>
        {enabled && <button type="button" disabled={busy} onClick={() => update(true)}>Turn off on this device</button>}
      </div>
      {enabled && <p role="status">Phone alerts are enabled on this device.</p>}
      {error && <p className="feedback error" role="alert">{error}</p>}
    </section>
  )
}
