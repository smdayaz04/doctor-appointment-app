import { useState } from 'react'

export default function AppointmentCode({ appointmentId }) {
  const [image, setImage] = useState('')
  const [error, setError] = useState(false)
  const [loading, setLoading] = useState(false)

  async function showCode() {
    setLoading(true)
    setError(false)
    try {
      const { toDataURL } = await import('qrcode')
      setImage(await toDataURL(appointmentId, { width: 180, margin: 3 }))
    } catch {
      setError(true)
    } finally {
      setLoading(false)
    }
  }

  return image ? <div>
    <img width="180" height="180" src={image} alt={`QR code for appointment ${appointmentId}`} />
    <p>Show this code at check-in.</p>
    <button type="button" onClick={() => setImage('')}>Hide QR code</button>
  </div> : <div>
    <button type="button" disabled={loading} onClick={showCode}>{loading ? 'Creating QR code…' : 'Show appointment QR code'}</button>
    {error && <p role="alert">Could not create the QR code. Use the appointment ID above.</p>}
  </div>
}
