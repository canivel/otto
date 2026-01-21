import { SignUp } from '@clerk/clerk-react'

export function SignupPage() {
  return (
    <div className="flex min-h-screen items-center justify-center">
      <SignUp
        routing="path"
        path="/signup"
        signInUrl="/login"
        forceRedirectUrl="/"
      />
    </div>
  )
}
