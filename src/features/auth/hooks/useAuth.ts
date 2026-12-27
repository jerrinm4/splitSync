import { useEffect, useState } from 'react'
import type { Session, User } from '@supabase/supabase-js'
import { supabase } from '@/lib/supabase'
import { useToast } from '@/hooks/use-toast'
import { clearSavedTrips } from '@/lib/offline/cache'
import { discardAll } from '@/lib/offline/outbox'
import { savedUser } from '@/lib/offline/session'

export function useAuth() {
  const { toast } = useToast()
  const [user, setUser] = useState<User | null>(savedUser)
  const [loading, setLoading] = useState(() => !savedUser())

  useEffect(() => {
    let active = true
    // No session can also mean the login could not be renewed offline; saved trips stay open then.
    const accept = (session: Session | null) => {
      if (!active) return
      setUser(session?.user ?? savedUser())
      setLoading(false)
    }
    supabase.auth.getSession().then(({ data: { session } }) => accept(session)).catch(error => {
      console.error('Error getting session:', error)
      accept(null)
    })
    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
      if (event !== 'SIGNED_OUT') accept(session)
      else if (active) { setUser(null); setLoading(false) }
    })
    return () => { active = false; subscription.unsubscribe() }
  }, [])

  const signInWithEmail = async (email: string) => {
    return supabase.auth.signInWithOtp({
      email,
      options: {
        emailRedirectTo: window.location.origin + '/trips'
      }
    })
  }

  const signInWithGoogle = async () => {
    return supabase.auth.signInWithOAuth({
      provider: 'google',
      options: {
        redirectTo: window.location.origin + '/trips'
      }
    })
  }

  const signOut = async () => {
    try {
      if (!navigator.onLine) throw new Error('Connect to the internet to sign out.')
      const { error } = await supabase.auth.signOut({ scope: 'local' })
      if (error) throw error
      if (user) await discardAll(user.id)
      await clearSavedTrips()
      localStorage.removeItem('lastSelectedTrip')
      sessionStorage.removeItem('auth_error_hash')
      window.location.assign('/login')
    } catch (err) {
      toast({ title: 'Could not sign out', description: err instanceof Error ? err.message : 'Please try again.', variant: 'destructive' })
    }
  }

  return {
    user,
    loading,
    signInWithEmail,
    signInWithGoogle,
    signOut
  }
}
