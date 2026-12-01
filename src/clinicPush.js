import { supabase } from './clinicClient'

export const pushKey = import.meta.env.VITE_CLINIC_VAPID_PUBLIC

export function clinicAlertsEnabled(userId) {
  try {
    return globalThis.Notification?.permission === 'granted' &&
      localStorage.getItem(`clinic-alerts:${userId}`) === 'enabled'
  } catch {
    return false
  }
}

export async function enableClinicAlerts(userId) {
  if (pushKey && supportsClinicPush()) await saveClinicPush(false)
  else if (!globalThis.Notification || await Notification.requestPermission() !== 'granted') {
    throw new Error('Alerts could not be enabled. Check this browser’s notification settings.')
  }
  localStorage.setItem(`clinic-alerts:${userId}`, 'enabled')
}

export async function showClinicAlert(doctor) {
  const options = {
    body: 'Open the clinic portal to check your updates.',
    tag: 'clinic-booking', icon: '/clinic-192.png', data: { path: doctor ? '/doctor' : '/portal' },
  }
  const registration = await navigator.serviceWorker?.getRegistration()
  if (registration?.active) await registration.showNotification('New clinic update', options)
  else if (globalThis.Notification?.permission === 'granted') new Notification('New clinic update', options)
}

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
