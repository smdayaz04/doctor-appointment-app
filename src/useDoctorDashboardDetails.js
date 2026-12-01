import { useEffect, useState } from 'react'
import { supabase } from './clinicClient'

export function useDoctorDashboardDetails(enabled, revision) {
  const [response, setResponse] = useState(null)
  useEffect(() => {
    if (!enabled) return
    let active = true
    const load = () => supabase.rpc('clinic_dashboard_details').then((result) => { if (active) setResponse(result) })
    load()
    const timer = setInterval(load, 30000)
    return () => { active = false; clearInterval(timer) }
  }, [enabled, revision])
  return response
}
