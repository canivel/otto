/**
 * Landing page for Otto Agent
 * Public page for visitors to learn about the platform
 */

import { Link, Navigate } from 'react-router-dom'
import { useAuth } from '@clerk/clerk-react'
import { useState, useEffect } from 'react'
import {
  Zap,
  GitBranch,
  Terminal,
  Shield,
  Clock,
  Users,
  ChevronDown,
  ChevronUp,
  Moon,
  Sun,
  Check,
} from 'lucide-react'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card'

// Dark mode key matches AppLayout
const DARK_MODE_KEY = 'otto_user_preferences'

function loadDarkMode(): boolean {
  try {
    const stored = localStorage.getItem(DARK_MODE_KEY)
    if (stored) {
      const parsed = JSON.parse(stored)
      return parsed.darkMode ?? false
    }
  } catch {
    // Ignore
  }
  return false
}

function saveDarkMode(isDark: boolean) {
  try {
    const stored = localStorage.getItem(DARK_MODE_KEY)
    const current = stored ? JSON.parse(stored) : {}
    localStorage.setItem(DARK_MODE_KEY, JSON.stringify({ ...current, darkMode: isDark }))
  } catch {
    // Ignore
  }
}

// Features data
const features = [
  {
    icon: Zap,
    title: 'Autonomous Execution',
    description:
      'AI agents work independently to complete stories, write tests, and fix bugs without constant supervision.',
  },
  {
    icon: GitBranch,
    title: 'GitHub Integration',
    description:
      'Seamlessly connect your repositories. Agents clone, commit, and push changes directly to your branches.',
  },
  {
    icon: Terminal,
    title: 'Real-time Monitoring',
    description:
      'Watch agents work in real-time through our terminal emulator. See every command and output as it happens.',
  },
  {
    icon: Shield,
    title: 'Secure Isolation',
    description:
      'Each run executes in an isolated Kubernetes pod with resource limits and network restrictions.',
  },
  {
    icon: Clock,
    title: 'Usage-based Billing',
    description:
      'Pay only for what you use. Track token consumption and costs per run with detailed breakdowns.',
  },
  {
    icon: Users,
    title: 'Team Collaboration',
    description:
      'Invite team members, manage roles, and share projects. Built-in audit logs for compliance.',
  },
]

// How it works steps
const howItWorks = [
  {
    step: 1,
    title: 'Connect Your Repo',
    description: 'Install our GitHub App and connect your repository in seconds.',
  },
  {
    step: 2,
    title: 'Define Your PRD',
    description: 'Create a Product Requirements Document with user stories and acceptance criteria.',
  },
  {
    step: 3,
    title: 'Start a Run',
    description: 'Click start and watch as the AI agent picks up stories and implements them.',
  },
  {
    step: 4,
    title: 'Review & Merge',
    description: 'Review the commits, run your tests, and merge the changes into your codebase.',
  },
]

// Pricing tiers
const pricingTiers = [
  {
    name: 'Free',
    price: '$0',
    period: '/month',
    description: 'Perfect for trying out Otto Agent',
    features: [
      '1,000 tokens included',
      '1 project',
      '1 team member',
      'Community support',
    ],
    cta: 'Get Started',
    highlighted: false,
  },
  {
    name: 'Pro',
    price: '$0.01',
    period: '/1K tokens',
    description: 'For teams building production software',
    features: [
      'Unlimited tokens (pay as you go)',
      'Unlimited projects',
      'Up to 10 team members',
      'Priority support',
      'Webhooks & API access',
      'Audit logs',
    ],
    cta: 'Start Free Trial',
    highlighted: true,
  },
  {
    name: 'Enterprise',
    price: 'Custom',
    period: '',
    description: 'For organizations with advanced needs',
    features: [
      'Volume discounts',
      'Unlimited team members',
      'SSO/SAML authentication',
      'Dedicated support',
      'SLA guarantees',
      'Custom integrations',
    ],
    cta: 'Contact Sales',
    highlighted: false,
  },
]

// FAQ items
const faqItems = [
  {
    question: 'What AI models does Otto Agent support?',
    answer:
      'Otto Agent supports Claude (Anthropic) and OpenAI models. You can choose which agent to use for each project or run.',
  },
  {
    question: 'How is billing calculated?',
    answer:
      'You pay based on token usage. We track input and output tokens for each run and charge at our published rates. You can monitor usage in real-time from your dashboard.',
  },
  {
    question: 'Is my code secure?',
    answer:
      'Yes. Each agent run executes in an isolated Kubernetes pod that is destroyed after completion. We never store your code permanently, and all data is encrypted in transit and at rest.',
  },
  {
    question: 'Can I use Otto Agent with private repositories?',
    answer:
      'Absolutely. Our GitHub App integration supports both public and private repositories. You control exactly which repos Otto Agent can access.',
  },
  {
    question: 'What happens if an agent run fails?',
    answer:
      'Failed runs don\'t create commits. You\'ll see the error logs in real-time and can debug what went wrong. Partial token usage is still billed.',
  },
  {
    question: 'Can I self-host Otto Agent?',
    answer:
      'Currently, Otto Agent is only available as a hosted service. We may offer self-hosted options for enterprise customers in the future.',
  },
]

// Footer links
const footerLinks = {
  product: [
    { name: 'Features', href: '#features' },
    { name: 'Pricing', href: '#pricing' },
    { name: 'Documentation', href: '/docs' },
    { name: 'Changelog', href: '/changelog' },
  ],
  company: [
    { name: 'About', href: '/about' },
    { name: 'Blog', href: '/blog' },
    { name: 'Careers', href: '/careers' },
    { name: 'Contact', href: '/contact' },
  ],
  legal: [
    { name: 'Privacy', href: '/privacy' },
    { name: 'Terms', href: '/terms' },
    { name: 'Security', href: '/security' },
  ],
}

function FAQItem({ question, answer }: { question: string; answer: string }) {
  const [isOpen, setIsOpen] = useState(false)

  return (
    <div className="border-b">
      <button
        className="flex w-full items-center justify-between py-4 text-left font-medium hover:text-primary transition-colors"
        onClick={() => setIsOpen(!isOpen)}
      >
        {question}
        {isOpen ? (
          <ChevronUp className="h-5 w-5 shrink-0" />
        ) : (
          <ChevronDown className="h-5 w-5 shrink-0" />
        )}
      </button>
      <div
        className={cn(
          'overflow-hidden transition-all duration-300',
          isOpen ? 'max-h-96 pb-4' : 'max-h-0'
        )}
      >
        <p className="text-muted-foreground">{answer}</p>
      </div>
    </div>
  )
}

export function LandingPage() {
  const { isSignedIn, isLoaded } = useAuth()
  const [isDarkMode, setIsDarkMode] = useState(loadDarkMode)

  // Apply dark mode
  useEffect(() => {
    if (isDarkMode) {
      document.documentElement.classList.add('dark')
    } else {
      document.documentElement.classList.remove('dark')
    }
  }, [isDarkMode])

  const toggleDarkMode = () => {
    const newValue = !isDarkMode
    setIsDarkMode(newValue)
    saveDarkMode(newValue)
  }

  // Redirect authenticated users to dashboard
  if (isLoaded && isSignedIn) {
    return <Navigate to="/dashboard" replace />
  }

  return (
    <div className="flex min-h-screen flex-col bg-background">
      {/* Header */}
      <header className="sticky top-0 z-50 border-b bg-background/95 backdrop-blur supports-[backdrop-filter]:bg-background/60">
        <div className="mx-auto flex h-14 max-w-7xl items-center justify-between px-4 sm:px-6 lg:px-8">
          {/* Logo */}
          <Link to="/" className="flex items-center gap-2 font-bold text-lg">
            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-primary text-primary-foreground">
              O
            </span>
            <span>Otto Agent</span>
          </Link>

          {/* Nav links (hidden on mobile) */}
          <nav className="hidden items-center gap-6 md:flex">
            <a
              href="#features"
              className="text-sm text-muted-foreground hover:text-foreground transition-colors"
            >
              Features
            </a>
            <a
              href="#how-it-works"
              className="text-sm text-muted-foreground hover:text-foreground transition-colors"
            >
              How it Works
            </a>
            <a
              href="#pricing"
              className="text-sm text-muted-foreground hover:text-foreground transition-colors"
            >
              Pricing
            </a>
            <a
              href="#faq"
              className="text-sm text-muted-foreground hover:text-foreground transition-colors"
            >
              FAQ
            </a>
          </nav>

          {/* Right side: dark mode + auth buttons */}
          <div className="flex items-center gap-2">
            <Button
              variant="ghost"
              size="icon"
              onClick={toggleDarkMode}
              aria-label={isDarkMode ? 'Switch to light mode' : 'Switch to dark mode'}
            >
              {isDarkMode ? <Sun className="h-5 w-5" /> : <Moon className="h-5 w-5" />}
            </Button>
            <Button variant="ghost" asChild>
              <Link to="/login">Log in</Link>
            </Button>
            <Button asChild>
              <Link to="/signup">Sign up</Link>
            </Button>
          </div>
        </div>
      </header>

      {/* Hero section */}
      <section className="relative overflow-hidden py-20 sm:py-32">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <div className="mx-auto max-w-3xl text-center">
            <h1 className="text-4xl font-bold tracking-tight sm:text-6xl">
              Autonomous coding agents{' '}
              <span className="text-primary">in the cloud</span>
            </h1>
            <p className="mt-6 text-lg leading-8 text-muted-foreground">
              Let AI agents build your software while you focus on what matters. Define your
              requirements, start a run, and watch as agents write code, run tests, and commit
              changes to your repository.
            </p>
            <div className="mt-10 flex items-center justify-center gap-4">
              <Button size="lg" asChild>
                <Link to="/signup">Get started for free</Link>
              </Button>
              <Button variant="outline" size="lg" asChild>
                <a href="#how-it-works">See how it works</a>
              </Button>
            </div>
          </div>
        </div>
        {/* Decorative gradient */}
        <div className="absolute inset-x-0 top-0 -z-10 h-full w-full">
          <div className="absolute inset-0 bg-gradient-to-br from-primary/5 via-transparent to-primary/5" />
        </div>
      </section>

      {/* Features section */}
      <section id="features" className="py-20 sm:py-32 bg-muted/50">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <div className="mx-auto max-w-2xl text-center">
            <h2 className="text-3xl font-bold tracking-tight sm:text-4xl">
              Everything you need to ship faster
            </h2>
            <p className="mt-4 text-lg text-muted-foreground">
              Otto Agent combines powerful AI agents with enterprise-grade infrastructure.
            </p>
          </div>
          <div className="mx-auto mt-16 grid max-w-5xl gap-8 sm:grid-cols-2 lg:grid-cols-3">
            {features.map((feature) => {
              const Icon = feature.icon
              return (
                <Card key={feature.title} className="border-0 shadow-none bg-transparent">
                  <CardHeader>
                    <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-primary/10 text-primary">
                      <Icon className="h-5 w-5" />
                    </div>
                    <CardTitle className="mt-4">{feature.title}</CardTitle>
                  </CardHeader>
                  <CardContent>
                    <CardDescription className="text-base">
                      {feature.description}
                    </CardDescription>
                  </CardContent>
                </Card>
              )
            })}
          </div>
        </div>
      </section>

      {/* How it works section */}
      <section id="how-it-works" className="py-20 sm:py-32">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <div className="mx-auto max-w-2xl text-center">
            <h2 className="text-3xl font-bold tracking-tight sm:text-4xl">
              How it works
            </h2>
            <p className="mt-4 text-lg text-muted-foreground">
              Get from idea to implementation in four simple steps.
            </p>
          </div>
          <div className="mx-auto mt-16 grid max-w-4xl gap-8 sm:grid-cols-2 lg:grid-cols-4">
            {howItWorks.map((item, index) => (
              <div key={item.step} className="relative text-center">
                {/* Connector line (hidden on last item) */}
                {index < howItWorks.length - 1 && (
                  <div className="absolute top-6 left-1/2 hidden h-0.5 w-full bg-border lg:block" />
                )}
                {/* Step number */}
                <div className="relative mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-primary text-primary-foreground text-lg font-bold">
                  {item.step}
                </div>
                <h3 className="mt-4 text-lg font-semibold">{item.title}</h3>
                <p className="mt-2 text-sm text-muted-foreground">{item.description}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Pricing section */}
      <section id="pricing" className="py-20 sm:py-32 bg-muted/50">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <div className="mx-auto max-w-2xl text-center">
            <h2 className="text-3xl font-bold tracking-tight sm:text-4xl">
              Simple, transparent pricing
            </h2>
            <p className="mt-4 text-lg text-muted-foreground">
              Start free, scale as you grow. Only pay for what you use.
            </p>
          </div>
          <div className="mx-auto mt-16 grid max-w-5xl gap-8 lg:grid-cols-3">
            {pricingTiers.map((tier) => (
              <Card
                key={tier.name}
                className={cn(
                  'flex flex-col',
                  tier.highlighted && 'border-primary shadow-lg ring-1 ring-primary'
                )}
              >
                <CardHeader>
                  {tier.highlighted && (
                    <div className="mb-2 inline-flex w-fit rounded-full bg-primary/10 px-3 py-1 text-xs font-medium text-primary">
                      Most Popular
                    </div>
                  )}
                  <CardTitle>{tier.name}</CardTitle>
                  <div className="mt-2 flex items-baseline">
                    <span className="text-4xl font-bold">{tier.price}</span>
                    <span className="text-muted-foreground">{tier.period}</span>
                  </div>
                  <CardDescription className="mt-2">{tier.description}</CardDescription>
                </CardHeader>
                <CardContent className="flex flex-1 flex-col">
                  <ul className="flex-1 space-y-3">
                    {tier.features.map((feature) => (
                      <li key={feature} className="flex items-start gap-2">
                        <Check className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
                        <span className="text-sm">{feature}</span>
                      </li>
                    ))}
                  </ul>
                  <Button
                    variant={tier.highlighted ? 'default' : 'outline'}
                    className="mt-8 w-full"
                    asChild
                  >
                    <Link to="/signup">{tier.cta}</Link>
                  </Button>
                </CardContent>
              </Card>
            ))}
          </div>
        </div>
      </section>

      {/* FAQ section */}
      <section id="faq" className="py-20 sm:py-32">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <div className="mx-auto max-w-2xl text-center">
            <h2 className="text-3xl font-bold tracking-tight sm:text-4xl">
              Frequently asked questions
            </h2>
            <p className="mt-4 text-lg text-muted-foreground">
              Can't find what you're looking for? Reach out to our support team.
            </p>
          </div>
          <div className="mx-auto mt-16 max-w-3xl">
            {faqItems.map((item) => (
              <FAQItem key={item.question} question={item.question} answer={item.answer} />
            ))}
          </div>
        </div>
      </section>

      {/* CTA section */}
      <section className="py-20 sm:py-32 bg-primary text-primary-foreground">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <div className="mx-auto max-w-2xl text-center">
            <h2 className="text-3xl font-bold tracking-tight sm:text-4xl">
              Ready to ship faster?
            </h2>
            <p className="mt-4 text-lg opacity-90">
              Join teams using Otto Agent to accelerate their development workflow.
            </p>
            <div className="mt-10 flex items-center justify-center gap-4">
              <Button size="lg" variant="secondary" asChild>
                <Link to="/signup">Get started for free</Link>
              </Button>
            </div>
          </div>
        </div>
      </section>

      {/* Footer */}
      <footer className="border-t py-12">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <div className="grid gap-8 sm:grid-cols-2 lg:grid-cols-4">
            {/* Brand column */}
            <div>
              <Link to="/" className="flex items-center gap-2 font-bold text-lg">
                <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-primary text-primary-foreground">
                  O
                </span>
                <span>Otto Agent</span>
              </Link>
              <p className="mt-4 text-sm text-muted-foreground">
                Autonomous coding agents in the cloud. Build software faster with AI.
              </p>
            </div>

            {/* Product links */}
            <div>
              <h4 className="font-semibold">Product</h4>
              <ul className="mt-4 space-y-2">
                {footerLinks.product.map((link) => (
                  <li key={link.name}>
                    <a
                      href={link.href}
                      className="text-sm text-muted-foreground hover:text-foreground transition-colors"
                    >
                      {link.name}
                    </a>
                  </li>
                ))}
              </ul>
            </div>

            {/* Company links */}
            <div>
              <h4 className="font-semibold">Company</h4>
              <ul className="mt-4 space-y-2">
                {footerLinks.company.map((link) => (
                  <li key={link.name}>
                    <a
                      href={link.href}
                      className="text-sm text-muted-foreground hover:text-foreground transition-colors"
                    >
                      {link.name}
                    </a>
                  </li>
                ))}
              </ul>
            </div>

            {/* Legal links */}
            <div>
              <h4 className="font-semibold">Legal</h4>
              <ul className="mt-4 space-y-2">
                {footerLinks.legal.map((link) => (
                  <li key={link.name}>
                    <a
                      href={link.href}
                      className="text-sm text-muted-foreground hover:text-foreground transition-colors"
                    >
                      {link.name}
                    </a>
                  </li>
                ))}
              </ul>
            </div>
          </div>

          {/* Bottom row */}
          <div className="mt-12 border-t pt-8 text-center text-sm text-muted-foreground">
            <p>&copy; {new Date().getFullYear()} Otto Agent. All rights reserved.</p>
          </div>
        </div>
      </footer>
    </div>
  )
}
