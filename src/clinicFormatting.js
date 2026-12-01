const isoDate = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' })
export const clinicDay = (date = new Date()) => isoDate.format(date)
export const visitLabel = (visit) => {
  const status = visit.visit_status || (visit.cancelled_at ? 'cancelled' : 'confirmed')
  return status[0].toUpperCase() + status.slice(1)
}

export function downloadFile(name, blob) {
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = name
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
