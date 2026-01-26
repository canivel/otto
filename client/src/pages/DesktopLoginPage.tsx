/**
 * Desktop Login Page
 *
 * Handles the OAuth flow for the desktop credential sync client.
 * Flow:
 * 1. Desktop client opens this page with state and redirect_uri params
 * 2. User logs in via Clerk
 * 3. After successful auth, this page calls the backend to get a session token
 * 4. Redirects to the desktop client's callback URL with the token
 */

import { useEffect, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useAuth, SignIn, useUser } from '@clerk/clerk-react'
import { Loader2, CheckCircle, XCircle, Monitor } from 'lucide-react'

export default function DesktopLoginPage() {
  const [searchParams] = useSearchParams()
  const { isSignedIn, getToken } = useAuth()
  const { user } = useUser()
  const [status, setStatus] = useState<'loading' | 'signin' | 'processing' | 'success' | 'error'>('loading')
  const [error, setError] = useState<string | null>(null)

  const state = searchParams.get('state')
  const redirectUri = searchParams.get('redirect_uri')

  useEffect(() => {
    // Validate required params
    if (!state || !redirectUri) {
      setStatus('error')
      setError('Missing required parameters (state or redirect_uri)')
      return
    }

    // Validate redirect URI is localhost (security)
    try {
      const url = new URL(redirectUri)
      if (url.hostname !== 'localhost' && url.hostname !== '127.0.0.1') {
        setStatus('error')
        setError('Invalid redirect URI - must be localhost')
        return
      }
    } catch {
      setStatus('error')
      setError('Invalid redirect URI format')
      return
    }

    if (!isSignedIn) {
      setStatus('signin')
      return
    }

    // User is signed in, proceed with token exchange
    handleTokenExchange()
  }, [isSignedIn, state, redirectUri])

  async function handleTokenExchange() {
    if (!state || !redirectUri) return

    setStatus('processing')

    try {
      // Get the Clerk session token
      const token = await getToken()
      if (!token) {
        throw new Error('Failed to get session token')
      }

      // Call backend to exchange for desktop client token
      const response = await fetch('/api/auth/desktop-callback', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`,
        },
        body: JSON.stringify({ state }),
      })

      if (!response.ok) {
        const data = await response.json()
        throw new Error(data.error || `Server error: ${response.status}`)
      }

      const data = await response.json()

      // Redirect to desktop client callback with the full auth data
      // Encode all auth info so the client doesn't need another server call
      const callbackUrl = new URL(redirectUri)
      callbackUrl.searchParams.set('code', data.sessionToken)
      callbackUrl.searchParams.set('state', state)
      callbackUrl.searchParams.set('orgId', data.orgId)
      callbackUrl.searchParams.set('userId', data.userId)
      if (data.email) {
        callbackUrl.searchParams.set('email', data.email)
      }

      setStatus('success')

      // Small delay to show success message
      setTimeout(() => {
        window.location.href = callbackUrl.toString()
      }, 1500)
    } catch (err) {
      console.error('Token exchange failed:', err)
      setStatus('error')
      setError(err instanceof Error ? err.message : 'Authentication failed')
    }
  }

  // Error state
  if (status === 'error') {
    return (
      <div className="min-h-screen flex items-center justify-center bg-gray-50 dark:bg-gray-900">
        <div className="max-w-md w-full p-8 bg-white dark:bg-gray-800 rounded-lg shadow-lg text-center">
          <XCircle className="h-16 w-16 text-red-500 mx-auto mb-4" />
          <h1 className="text-2xl font-bold text-gray-900 dark:text-white mb-2">
            Authentication Failed
          </h1>
          <p className="text-gray-600 dark:text-gray-400 mb-6">{error}</p>
          <p className="text-sm text-gray-500 dark:text-gray-500">
            You can close this window and try again from the desktop client.
          </p>
        </div>
      </div>
    )
  }

  // Success state
  if (status === 'success') {
    return (
      <div className="min-h-screen flex items-center justify-center bg-gray-50 dark:bg-gray-900">
        <div className="max-w-md w-full p-8 bg-white dark:bg-gray-800 rounded-lg shadow-lg text-center">
          <CheckCircle className="h-16 w-16 text-green-500 mx-auto mb-4" />
          <h1 className="text-2xl font-bold text-gray-900 dark:text-white mb-2">
            Authentication Successful!
          </h1>
          <p className="text-gray-600 dark:text-gray-400 mb-4">
            Redirecting back to Otto Credential Sync...
          </p>
          <Loader2 className="h-6 w-6 animate-spin text-blue-500 mx-auto" />
        </div>
      </div>
    )
  }

  // Processing state
  if (status === 'processing') {
    return (
      <div className="min-h-screen flex items-center justify-center bg-gray-50 dark:bg-gray-900">
        <div className="max-w-md w-full p-8 bg-white dark:bg-gray-800 rounded-lg shadow-lg text-center">
          <Loader2 className="h-16 w-16 animate-spin text-blue-500 mx-auto mb-4" />
          <h1 className="text-2xl font-bold text-gray-900 dark:text-white mb-2">
            Completing Authentication
          </h1>
          <p className="text-gray-600 dark:text-gray-400">
            Please wait while we set up your credentials...
          </p>
        </div>
      </div>
    )
  }

  // Loading state
  if (status === 'loading') {
    return (
      <div className="min-h-screen flex items-center justify-center bg-gray-50 dark:bg-gray-900">
        <Loader2 className="h-8 w-8 animate-spin text-blue-500" />
      </div>
    )
  }

  // Sign in state
  return (
    <div className="min-h-screen flex items-center justify-center bg-gray-50 dark:bg-gray-900 p-4">
      <div className="max-w-md w-full">
        {/* Header */}
        <div className="text-center mb-8">
          <div className="flex items-center justify-center gap-3 mb-4">
            <Monitor className="h-10 w-10 text-blue-500" />
            <h1 className="text-3xl font-bold text-gray-900 dark:text-white">
              Otto Credential Sync
            </h1>
          </div>
          <p className="text-gray-600 dark:text-gray-400">
            Sign in to connect your desktop client to Otto
          </p>
        </div>

        {/* Clerk Sign In */}
        <div className="bg-white dark:bg-gray-800 rounded-lg shadow-lg p-6">
          <SignIn
            appearance={{
              elements: {
                rootBox: 'w-full',
                card: 'shadow-none p-0',
                headerTitle: 'hidden',
                headerSubtitle: 'hidden',
                socialButtonsBlockButton: 'w-full',
                formButtonPrimary: 'bg-blue-600 hover:bg-blue-700',
              },
            }}
            routing="hash"
            signUpUrl="/sign-up"
            afterSignInUrl={`/auth/desktop-login?state=${state}&redirect_uri=${encodeURIComponent(redirectUri || '')}`}
          />
        </div>

        {/* Info */}
        <div className="mt-6 text-center text-sm text-gray-500 dark:text-gray-400">
          <p>
            After signing in, you'll be redirected back to the desktop client.
          </p>
        </div>
      </div>
    </div>
  )
}
