import type { Metadata } from "next"
import type React from "react"
import Link from "next/link"
import {
  Rocket,
  KeyRound,
  AlertCircle,
  Send,
  CheckCircle2,
  ActivitySquare,
  Key,
  Webhook,
  Gauge,
  ShieldAlert,
} from "lucide-react"
import { Card, CardHeader, CardTitle, CardDescription } from "@/components/ui/card"
import { Badge } from "@/components/ui/badge"
import { Separator } from "@/components/ui/separator"

export const metadata: Metadata = {
  title: "Documentation",
  description: "AuthBox developer documentation — explore guides, API references, and security best practices.",
}

interface DocLink {
  href: string
  title: string
  description: string
  icon: React.ComponentType<{ className?: string }>
  badge?: string
}

const docSections: { title: string; links: DocLink[] }[] = [
  {
    title: "Getting Started",
    links: [
      {
        href: "/docs/quickstart",
        title: "Quick Start",
        description:
          "Get from zero to your first verified OTP in under 5 minutes with a step-by-step walkthrough.",
        icon: Rocket,
        badge: "Start here",
      },
      {
        href: "/docs/api-reference#authentication",
        title: "Authentication",
        description:
          "Understand API key authentication, token-based auth, and how to secure your requests.",
        icon: KeyRound,
      },
      {
        href: "/docs/api-reference#error-model",
        title: "Error Handling",
        description:
          "Structured error responses with machine-readable codes, HTTP status mapping, and retry guidance.",
        icon: AlertCircle,
      },
    ],
  },
  {
    title: "Verification",
    links: [
      {
        href: "/docs/api-reference#send-otp",
        title: "Send OTP",
        description:
          "Send a one-time password via SMS, Email, or WhatsApp to any destination address.",
        icon: Send,
      },
      {
        href: "/docs/api-reference#check-otp",
        title: "Check OTP",
        description:
          "Validate a submitted code against an active verification session and retrieve the result.",
        icon: CheckCircle2,
      },
      {
        href: "/docs/api-reference#verification-status",
        title: "Verification Status",
        description:
          "Poll or retrieve the current state of any verification by its ID.",
        icon: ActivitySquare,
      },
    ],
  },
  {
    title: "Account",
    links: [
      {
        href: "/docs/api-reference#api-keys",
        title: "API Keys",
        description:
          "Create, list, and revoke API keys. Scope permissions per key and rotate credentials safely.",
        icon: Key,
      },
      {
        href: "#",
        title: "Webhooks",
        description:
          "Receive real-time events when verifications complete, expire, or fail — push instead of poll.",
        icon: Webhook,
        badge: "Coming soon",
      },
    ],
  },
  {
    title: "Security",
    links: [
      {
        href: "/docs/rate-limits",
        title: "Rate Limits",
        description:
          "Understand per-tier limits, per-destination throttling, and how to handle 429 responses gracefully.",
        icon: Gauge,
      },
      {
        href: "/docs/api-reference#error-model",
        title: "Best Practices",
        description:
          "Recommended patterns for key storage, request signing, error handling, and abuse prevention.",
        icon: ShieldAlert,
      },
    ],
  },
]

export default function DocsPage() {
  return (
    <div className="mx-auto max-w-4xl px-4 py-10 sm:px-6 lg:px-8 lg:py-16">
      {/* Page header */}
      <div className="mb-10">
        <Badge variant="secondary" className="mb-4 font-mono text-xs">
          Documentation
        </Badge>
        <h1 className="text-3xl font-bold tracking-tight text-foreground sm:text-4xl">
          AuthBox Documentation
        </h1>
        <p className="mt-4 max-w-2xl text-base text-muted-foreground">
          Everything you need to integrate multi-channel OTP, TOTP, and MFA into your
          application. Start with the Quick Start guide or jump straight into the API
          reference.
        </p>
      </div>

      {/* Quick jump cards */}
      <div className="mb-12 grid gap-3 sm:grid-cols-3">
        {[
          {
            href: "/docs/quickstart",
            label: "Quick Start",
            desc: "Up and running in 5 min",
            icon: Rocket,
          },
          {
            href: "/docs/api-reference",
            label: "API Reference",
            desc: "Complete endpoint docs",
            icon: KeyRound,
          },
          {
            href: "/playground",
            label: "Playground",
            desc: "Test the API live",
            icon: ActivitySquare,
          },
        ].map((item) => {
          const Icon = item.icon
          return (
            <Link
              key={item.href}
              href={item.href}
              className="group flex items-center gap-3 rounded-xl border border-border bg-card p-4 transition-all hover:border-foreground/20 hover:shadow-sm"
            >
              <div className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-muted ring-1 ring-border transition-colors group-hover:bg-foreground/5">
                <Icon className="size-4 text-foreground" />
              </div>
              <div>
                <p className="text-sm font-medium text-foreground">{item.label}</p>
                <p className="text-xs text-muted-foreground">{item.desc}</p>
              </div>
            </Link>
          )
        })}
      </div>

      <Separator className="mb-12" />

      {/* Categorized doc links */}
      <div className="flex flex-col gap-12">
        {docSections.map((section) => (
          <div key={section.title}>
            <h2 className="mb-4 text-xs font-semibold uppercase tracking-widest text-muted-foreground">
              {section.title}
            </h2>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {section.links.map((link) => {
                const Icon = link.icon
                const isDisabled = link.href === "#"
                return (
                  <Card
                    key={link.href}
                    className={
                      isDisabled
                        ? "opacity-60"
                        : "transition-shadow hover:shadow-md"
                    }
                    size="sm"
                  >
                    <CardHeader>
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-muted ring-1 ring-border">
                          <Icon className="size-3.5 text-foreground" />
                        </div>
                        {link.badge && (
                          <Badge variant="secondary" className="shrink-0 text-xs">
                            {link.badge}
                          </Badge>
                        )}
                      </div>
                      <CardTitle className="mt-2.5">
                        {isDisabled ? (
                          <span>{link.title}</span>
                        ) : (
                          <Link
                            href={link.href}
                            className="hover:underline hover:underline-offset-2"
                          >
                            {link.title}
                          </Link>
                        )}
                      </CardTitle>
                      <CardDescription>{link.description}</CardDescription>
                    </CardHeader>
                  </Card>
                )
              })}
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}
