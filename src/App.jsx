import { lazy, Suspense, useEffect, useState } from 'react'
import { BrowserRouter, Route, Routes, useLocation, useNavigate } from 'react-router-dom'
import ClinicSite, { SiteFooter, SiteHeader } from './ClinicSite'
import { clinic } from './clinicDetails'
import ClinicPolicy from './ClinicPolicy'
import { supabase } from './clinicClient'
import './App.css'

const PatientPortal = lazy(() => import('./PatientPortal'))

const emailSignInEnabled = import.meta.env.VITE_EMAIL_SIGN_IN === 'true'

function PagePosition() {
  const { pathname, hash, search } = useLocation()
  useEffect(() => {
    const page = { '/portal': 'Appointment Booking', '/doctor': 'Doctor Sign-in', '/privacy': 'Patient Privacy', '/terms': 'Booking Terms' }[pathname.replace(/\/$/, '')]
    document.title = page ? `${page} | ${clinic}` : `${clinic} | Santosh Nagar`
    if (hash) document.getElementById(hash.slice(1))?.scrollIntoView()
    else window.scrollTo(0, 0)
  }, [pathname, hash, search])
  return null
}

function PortalEntry({ doctorOnly = false }) {
  const navigate = useNavigate()
  const [session, setSession] = useState(null)
  const [loading, setLoading] = useState(Boolean(supabase))
  const [signingIn, setSigningIn] = useState(false)
  const [error, setError] = useState('')
  const [access, setAccess] = useState(null)
  const [emailMode, setEmailMode] = useState(false)
  const [email, setEmail] = useState('')
  const [linkSent, setLinkSent] = useState(false)
  const [passwordMode, setPasswordMode] = useState(false)
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [recovery, setRecovery] = useState(false)
  const [resetMode, setResetMode] = useState(false)
  const [resetEmail, setResetEmail] = useState('')
  const [resetCode, setResetCode] = useState('')
  const [passwordUpdated, setPasswordUpdated] = useState(false)
  const userId = session?.user.id

  useEffect(() => {
    if (!supabase) return
    const { data } = supabase.auth.onAuthStateChange((event, next) => {
      if (event === 'PASSWORD_RECOVERY') setRecovery(true)
      setSession(next)
      setLoading(false)
    })
    return () => data.subscription.unsubscribe()
  }, [])

  useEffect(() => {
    if (!doctorOnly || !userId) return
    let active = true
    supabase.rpc('is_clinic_admin').then(({ data, error }) => {
      if (active) setAccess({ userId, allowed: data === true, error: Boolean(error) })
    })
    return () => { active = false }
  }, [doctorOnly, userId])

  async function signIn() {
    setSigningIn(true)
    setError('')
    try {
      const { error } = await supabase.auth.signInWithOAuth({
        provider: 'google',
        options: {
          redirectTo: new URL(doctorOnly ? '/doctor' : '/portal', window.location.origin).href,
          queryParams: { prompt: 'select_account' },
        },
      })
      if (error) throw error
    } catch (failure) {
      setError(failure.message || 'Could not sign in. Please try again.')
      setSigningIn(false)
    }
  }

  async function sendPasswordReset(event) {
    event?.preventDefault()
    if (!email.trim() || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      setError('Enter your email address before requesting a reset.')
      return
    }
    setSigningIn(true)
    setError('')
    try {
      const { error } = await supabase.auth.resetPasswordForEmail(email.trim(), {
        redirectTo: new URL(doctorOnly ? '/doctor' : '/portal', window.location.origin).href,
      })
      if (error) throw error
      setResetEmail(email.trim())
    } catch {
      setError('Could not request a password reset right now. Try again shortly.')
    } finally {
      setSigningIn(false)
    }
  }

  async function verifyPasswordReset(event) {
    event.preventDefault()
    setSigningIn(true)
    setError('')
    try {
      const { data, error } = await supabase.auth.verifyOtp({
        email: resetEmail, token: resetCode.trim(), type: 'recovery',
      })
      if (error || !data.session) throw error || new Error('No recovery session')
      setResetCode('')
      setRecovery(true)
    } catch {
      setError('That code is incorrect or expired. Try again or send a new code.')
    } finally {
      setSigningIn(false)
    }
  }

  async function sendSignInLink(event) {
    event.preventDefault()
    if (!emailSignInEnabled) return
    setSigningIn(true)
    setError('')
    try {
      const { error } = await supabase.auth.signInWithOtp({
        email: email.trim(),
        options: { emailRedirectTo: new URL('/portal', window.location.origin).href },
      })
      if (error) throw error
      setLinkSent(true)
    } catch {
      setError('Could not send a sign-in link. Check the email address or try again shortly.')
    } finally {
      setSigningIn(false)
    }
  }

  async function signInWithPassword(event) {
    event.preventDefault()
    setSigningIn(true)
    setError('')
    try {
      const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password })
      if (error) throw error
      if (doctorOnly) navigate('/doctor', { replace: true })
    } catch {
      setError('Could not log in. Check your email and password, or use Google.')
    } finally {
      setPassword('')
      setSigningIn(false)
    }
  }

  const passwordForm = (
    <form className="login-options" onSubmit={signInWithPassword}>
      <label>Email address<input type="email" autoComplete="username" required value={email}
        onChange={(event) => setEmail(event.target.value)} /></label>
      <label>Password<input type={showPassword ? 'text' : 'password'} autoComplete="current-password" required value={password}
        onChange={(event) => setPassword(event.target.value)} /></label>
      <label className="show-password"><input type="checkbox" checked={showPassword}
        onChange={(event) => setShowPassword(event.target.checked)} /> Show password</label>
      <button className="primary" disabled={signingIn}>{signingIn ? 'Logging in…' : 'Log in'}</button>
      <button type="button" disabled={signingIn} onClick={() => {
        setResetMode(true); setResetEmail(''); setResetCode(''); setError(''); setPassword('')
      }}>Forgot password?</button>
      {passwordUpdated && <p role="status">Password updated. Sign in with your new password.</p>}
      <button type="button" disabled={signingIn} onClick={() => {
        setPasswordMode(false)
        setPassword('')
        setShowPassword(false)
        setError('')
      }}>Back to login options</button>
    </form>
  )

  const allowed = access?.userId === userId && access?.allowed
  const checkingDoctor = doctorOnly && session && access?.userId !== userId
  if (recovery || resetMode) return <div className="portal-shell">
    <SiteHeader portal />
    <main className="portal-entry wrap"><section className="entry-card">
      <h1>Reset your password</h1>
      {!recovery ? <form className="login-options" onSubmit={resetEmail ? verifyPasswordReset : sendPasswordReset}>
        {resetEmail ? <>
          <p role="status">If this account can receive reset email, it will arrive shortly. Enter the code here or open the reset link if your email contains one.</p>
          <label>Email reset code<input type="text" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6,10}"
            required maxLength={10} value={resetCode} onChange={(event) => setResetCode(event.target.value)} /></label>
          <button className="primary" disabled={signingIn}>Verify code</button>
          <button type="button" disabled={signingIn} onClick={sendPasswordReset}>Resend reset email</button>
          <button type="button" disabled={signingIn} onClick={() => { setResetEmail(''); setResetCode(''); setError('') }}>Use a different email</button>
        </> : <>
          <label>Email address<input type="email" autoComplete="email" required value={email} onChange={(event) => setEmail(event.target.value)} /></label>
          <button className="primary" disabled={signingIn}>Send password reset email</button>
        </>}
        <button type="button" disabled={signingIn} onClick={() => { setResetMode(false); setError('') }}>Back to login</button>
        {error && <p role="alert">{error}</p>}
      </form> : <form className="login-options" onSubmit={async (event) => {
        event.preventDefault()
        const fields = new FormData(event.currentTarget)
        if (fields.get('new-password') !== fields.get('confirm-password')) {
          setError('The passwords do not match.')
          return
        }
        setSigningIn(true)
        setError('')
        try {
          const { error } = await supabase.auth.updateUser({ password: fields.get('new-password') })
          if (error) throw error
          await supabase.auth.signOut({ scope: 'local' })
          setPasswordMode(true)
          setPasswordUpdated(true)
          setResetMode(false)
          setResetEmail('')
          setRecovery(false)
        } catch {
          setError('Could not update the password. Request a fresh reset code and try again.')
        } finally {
          setSigningIn(false)
        }
      }}>
        <label>New password<input name="new-password" type="password" autoComplete="new-password" minLength={12} required /></label>
        <label>Confirm password<input name="confirm-password" type="password" autoComplete="new-password" minLength={12} required /></label>
        <button className="primary" disabled={signingIn}>Save new password</button>
        {error && <p role="alert">{error}</p>}
      </form>}
    </section></main>
    <SiteFooter />
  </div>
  if (doctorOnly) {
    if (session && allowed) return <PatientPortal key={userId} user={session.user} admin />
    return (
      <div className="portal-shell">
        <SiteHeader portal />
        <main className="portal-entry portal-entry-doctor wrap"><section className="entry-card">
            <p className="eyebrow">{clinic}</p>
            <h1>Doctor sign-in</h1>
            <p>Use the account registered for Doctor Dashboard access.</p>
            {loading || checkingDoctor ? <p role="status">Checking access…</p> : supabase ? (
              <>
                {session && <p className="setup-note">Signed in as <strong>{session.user.email}</strong>. {access?.error
                  ? 'Could not verify doctor access. Reload to try again.'
                  : 'This account does not have doctor access.'}</p>}
                {passwordMode ? passwordForm : <div className="login-options">
                  <button className="primary" disabled={signingIn} onClick={() => { setPasswordMode(true); setError('') }}>Log in with password</button>
                  <button disabled={signingIn} onClick={signIn}>
                    {signingIn ? 'Connecting…' : session ? 'Choose another Google account' : 'Continue with Google'}
                  </button>
                </div>}
              </>
            ) : <p className="setup-note">Online sign-in will open after clinic setup.</p>}
            {error && <p role="alert" className="feedback error">{error}</p>}
        </section></main>
        <SiteFooter />
      </div>
    )
  }

  return (
    <div className="portal-shell">
      <SiteHeader portal />
      {session ? <PatientPortal key={session.user.id} user={session.user} /> : (
        <main className="portal-entry portal-entry-patient wrap"><section className="entry-card">
          <p className="eyebrow">{clinic}</p>
          <h1>Log in</h1>
          <p>Sign in to check availability, book a visit, or manage an existing appointment.</p>
          {loading ? <p role="status">Checking sign-in…</p> : !supabase ? (
            <p className="setup-note">Online sign-in will open after clinic setup.</p>
          ) : passwordMode ? passwordForm : emailMode ? (
            <div className="login-options">
              {!emailSignInEnabled ? <p className="setup-note">Email login will open after email delivery is connected.</p>
                : linkSent ? <p role="status">Check your inbox and open the sign-in link in this browser.</p>
                : <form onSubmit={sendSignInLink}>
                  <label>Email address<input type="email" autoComplete="email" required value={email}
                    onChange={(event) => setEmail(event.target.value)} /></label>
                  <button className="primary" disabled={signingIn}>{signingIn ? 'Sending…' : 'Send sign-in link'}</button>
                </form>}
              <button type="button" disabled={signingIn} onClick={() => {
                setEmailMode(false)
                setLinkSent(false)
                setError('')
              }}>Back to login options</button>
            </div>
          ) : (
            <div className="login-options" role="group" aria-label="Login options">
              <button className="primary" disabled={signingIn} onClick={() => { setPasswordMode(true); setError('') }}>Log in with password</button>
              <button disabled={signingIn} onClick={signIn}>{signingIn ? 'Connecting…' : 'Continue with Google'}</button>
              <button disabled={signingIn} onClick={() => { setEmailMode(true); setError('') }}>
                <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="5" width="18" height="14" rx="2" /><path d="m4 7 8 6 8-6" /></svg>
                Continue with Email
              </button>
            </div>
          )}
          {error && <p role="alert" className="feedback error">{error}</p>}
        </section>
        <aside className="booking-guide" aria-labelledby="booking-guide-title">
          <h2 id="booking-guide-title">How online booking works</h2>
          <ol>
            <li><strong>Log in</strong><p>Use the same login method to come back to your appointments.</p></li>
            <li><strong>Choose a time</strong><p>See the available dates and times, then tell us the reason for your visit.</p></li>
            <li><strong>Check your request</strong><p>Look under My appointments for confirmation. You can also cancel or request a different time there.</p></li>
          </ol>
        </aside></main>
      )}
      <SiteFooter />
    </div>
  )
}

export default function App() {
  return (
    <BrowserRouter>
      <PagePosition />
      <Routes>
        <Route path="/portal" element={<Suspense fallback={<main className="wrap"><p role="status">Loading portal…</p></main>}><PortalEntry key="patient" /></Suspense>} />
        <Route path="/doctor" element={<Suspense fallback={<main className="wrap"><p role="status">Loading dashboard…</p></main>}><PortalEntry key="doctor" doctorOnly /></Suspense>} />
        <Route path="/privacy" element={<ClinicPolicy />} />
        <Route path="/terms" element={<ClinicPolicy terms />} />
        <Route path="*" element={<ClinicSite />} />
      </Routes>
    </BrowserRouter>
  )
}
