import { useEffect, useState } from 'react'
import { Navigate } from '@tanstack/react-router'
import { AlertCircle, MailCheck, WifiOff } from 'lucide-react'
import { BrandMark } from '@/components/layout/BrandMark'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { useAuth } from '@/features/auth/hooks/useAuth'
import { useOnline } from '@/hooks/use-online'
import { useTheme } from '@/lib/theme'

const GoogleIcon = () => (
  <svg aria-hidden="true" viewBox="0 0 24 24">
    <path d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" fill="#4285F4" />
    <path d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" fill="#34A853" />
    <path d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z" fill="#FBBC05" />
    <path d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z" fill="#EA4335" />
  </svg>
)

const reason = (error: unknown) => error instanceof Error ? error.message : 'An unexpected error occurred'

export default function LoginPage() {
  const [email, setEmail] = useState('')
  const [loading, setLoading] = useState(false)
  // The address was saved before Supabase started, because an error in it can make Supabase hang.
  const [errorMsg, setErrorMsg] = useState(() => {
    const params = new URLSearchParams((sessionStorage.getItem('auth_error_hash') || window.location.hash).replace('#', '?'))
    return params.get('error_description') || (params.has('error') ? 'Authentication error. Please try signing in again.' : '')
  })
  const [linkSent, setLinkSent] = useState(false)
  const { signInWithEmail, signInWithGoogle, user, loading: authLoading } = useAuth()
  const online = useOnline()
  useTheme()

  useEffect(() => {
    // Clear a used error before the next sign-in.
    sessionStorage.removeItem('auth_error_hash')
    if (window.location.hash) window.history.replaceState(null, '', window.location.pathname + window.location.search)
  }, [])

  if (authLoading) return <div className="grid place-items-center" role="status"><BrandMark className="h-16 w-16 animate-pulse" /><span className="sr-only">Loading...</span></div>
  if (user) return <Navigate to="/trips" />

  const signIn = async (event: React.FormEvent) => {
    event.preventDefault()
    setLoading(true)
    setErrorMsg('')
    try {
      const { error } = await signInWithEmail(email)
      if (error) setErrorMsg(error.message)
      else setLinkSent(true)
    } catch (error) {
      setErrorMsg(reason(error))
    } finally {
      setLoading(false)
    }
  }
  const signInGoogle = async () => {
    try {
      const { error } = await signInWithGoogle()
      if (error) setErrorMsg(error.message)
    } catch (error) {
      setErrorMsg(reason(error))
    }
  }

  if (linkSent) return (
    <Card className="mx-auto flex max-w-sm flex-col items-center gap-4 p-6 text-center">
      <span className="grid h-14 w-14 place-items-center rounded-full bg-primary/15 text-primary"><MailCheck aria-hidden="true" className="h-7 w-7" /></span>
      <h1 className="text-2xl font-bold tracking-tight">Check your email</h1>
      <p className="text-muted-foreground">We sent a sign-in link to <strong className="block text-foreground">{email}</strong></p>
      <p className="text-sm text-muted-foreground">Open the link on this device. You can close this page.</p>
      <Button variant="ghost" onClick={() => setLinkSent(false)}>Use a different email</Button>
    </Card>
  )

  return (
    <div className="mx-auto max-w-sm space-y-6">
      <div className="flex flex-col items-center gap-3 text-center">
        <BrandMark className="h-20 w-20" />
        <h1 className="text-3xl font-extrabold tracking-tight">SplitSync</h1>
        <p className="text-muted-foreground">Share costs with your group, and see who owes what.</p>
      </div>
      <Card className="space-y-4 p-5">
        {!online && <p role="status" className="flex items-start gap-2 text-sm"><WifiOff aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0" /><span><strong>Needs internet.</strong> Sign in once, and the app then also works offline.</span></p>}
        {errorMsg && <p role="alert" className="flex items-start gap-2 rounded-xl border border-destructive/40 bg-destructive/10 p-3 text-sm text-destructive"><AlertCircle aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0" /><span className="min-w-0">{errorMsg}</span></p>}
        <form onSubmit={signIn} className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="email">Email Address</Label>
            <Input id="email" type="email" inputMode="email" autoComplete="email" placeholder="name@example.com" required value={email} onChange={event => setEmail(event.target.value)} className="h-12 md:h-12 md:text-base" />
          </div>
          <Button size="lg" className="w-full" type="submit" disabled={loading || !email || !online}>{loading ? 'Sending link...' : 'Sign In with Magic Link'}</Button>
        </form>
        <p className="flex items-center gap-3 text-xs text-muted-foreground before:h-px before:flex-1 before:bg-border after:h-px after:flex-1 after:bg-border">or</p>
        <Button type="button" variant="outline" size="lg" className="w-full [&_svg]:size-5" disabled={!online} onClick={() => { void signInGoogle() }}><GoogleIcon /> Continue with Google</Button>
      </Card>
      <p className="text-center text-xs text-muted-foreground">New here? Signing in makes your account.</p>
    </div>
  )
}
