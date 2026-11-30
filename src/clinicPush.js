import { supabase } from './clinicClient'

export const pushKey = import.meta.env.VITE_CLINIC_VAPID_PUBLIC

export function supportsClinicPush() {
  return 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window
}

function decodeKey(key) {
  const base64 = key.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(key.length / 4) * 4, '=')
  return Uint8Array.from(atob(base64), (character) => character.charCodeAt(0))
}

export async function existingClinicSubscription() {
  if (!supportsClinicPush()) return null
  const registration = await navigator.serviceWorker.getRegistration()
  return registration?.pushManager.getSubscription()
}

export async function saveClinicPush(availability) {
  const permission = await Notification.requestPermission()
  if (permission !== 'granted') throw new Error('Allow notifications in your browser settings to receive phone alerts.')
  const registration = await navigator.serviceWorker.getRegistration()
  if (!registration?.active) throw new Error('Reload this page and try enabling phone alerts again.')
  const existing = await registration.pushManager.getSubscription()
  const subscription = existing || await registration.pushManager.subscribe({
    userVisibleOnly: true, applicationServerKey: decodeKey(pushKey),
  })
  const { endpoint, keys } = subscription.toJSON()
  const { error } = await supabase.rpc('register_clinic_push', {
    p_endpoint: endpoint, p_p256dh: keys.p256dh, p_auth: keys.auth, p_availability: availability,
  })
  if (error) {
    if (!existing) await subscription.unsubscribe().catch(() => {})
    throw error
  }
}

export async function removeClinicPush() {
  const subscription = await existingClinicSubscription()
  if (!subscription) return
  const { error } = await supabase.rpc('remove_clinic_push', { p_endpoint: subscription.endpoint })
  await subscription.unsubscribe()
  if (error) throw error
}
