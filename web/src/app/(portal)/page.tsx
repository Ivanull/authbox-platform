import Link from "next/link"
import {
  MessageSquare,
  ShieldCheck,
  Layers,
  ClipboardList,
  Lock,
  Code2,
  ArrowRight,
  Zap,
  Globe,
  Users,
} from "lucide-react"
import { Button } from "@/components/ui/button"
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  CardDescription,
} from "@/components/ui/card"
import { Badge } from "@/components/ui/badge"
import { CodeBlock } from "@/components/code-block"
import { Separator } from "@/components/ui/separator"

export const metadata = {
  title: "AuthBox — Enterprise Authentication Platform",
  description:
    "Multi-channel verification, TOTP, and MFA APIs for your applications. Integrate in minutes, scale to millions.",
}

const features = [
  {
    icon: MessageSquare,
    title: "Multi-Channel OTP",
    description:
      "Send one-time passwords via SMS, Email, and WhatsApp. Reach your users wherever they are with a single unified API.",
    badge: "Core",
  },
  {
    icon: ShieldCheck,
    title: "TOTP Support",
    description:
      "Fully compatible with authenticator apps like Google Authenticator and Authy. RFC 6238 compliant time-based OTPs.",
    badge: "Core",
  },
  {
    icon: Layers,
    title: "Enterprise APIs",
    description:
      "Public REST APIs with complete tenant isolation, per-key rate limiting, scoped permissions, and usage analytics.",
    badge: "API",
  },
  {
    icon: ClipboardList,
    title: "Audit & Compliance",
    description:
      "Immutable audit trail for every verification event. Structured logs compatible with your SIEM, exportable on demand.",
    badge: "Security",
  },
  {
    icon: Lock,
    title: "Defense in Depth",
    description:
      "Argon2id password hashing, AES-256-GCM encryption at rest, adaptive rate limiting, and abuse pattern detection.",
    badge: "Security",
  },
  {
    icon: Code2,
    title: "Developer First",
    description:
      "Predictable REST responses, webhook events, idempotency keys, and comprehensive error codes. Start in minutes.",
    badge: "DX",
  },
]

const stats = [
  { label: "Uptime SLA", value: "99.9%", icon: Zap },
  { label: "API Latency (p50)", value: "<80ms", icon: Globe },
  { label: "Verification Channels", value: "3+", icon: MessageSquare },
  { label: "Tenants Supported", value: "Unlimited", icon: Users },
]

const sendOtpExample = `curl -X POST https://api.authbox.io/api/v1/verify/send \\
  -H "Content-Type: application/json" \\
  -H "X-API-Key: ak_live_••••••••••••••••" \\
  -d '{
    "channel": "sms",
    "destination": "+14155552671",
    "metadata": { "userId": "usr_abc123" }
  }'`

const sendOtpResponse = `{
  "success": true,
  "data": {
    "verificationId": "ver_01HZ2X9K4QRST8ABCD",
    "channel": "sms",
    "status": "PENDING",
    "expiresAt": "2026-03-26T12:15:00Z"
  }
}`

const verifyOtpExample = `curl -X POST https://api.authbox.io/api/v1/verify/check \\
  -H "Content-Type: application/json" \\
  -H "X-API-Key: ak_live_••••••••••••••••" \\
  -d '{
    "verificationId": "ver_01HZ2X9K4QRST8ABCD",
    "code": "482917"
  }'`

const verifyOtpResponse = `{
  "success": true,
  "data": {
    "verificationId": "ver_01HZ2X9K4QRST8ABCD",
    "status": "VERIFIED",
    "channel": "sms"
  }
}`

export default function HomePage() {
  return (
    <div className="flex flex-col">
      {/* Hero Section */}
      <section className="relative overflow-hidden border-b border-border/60 bg-gradient-to-b from-background to-muted/30">
        {/* Subtle dot-grid background */}
        <div
          className="pointer-events-none absolute inset-0 opacity-[0.04]"
          style={{
            backgroundImage:
              "radial-gradient(circle, currentColor 1px, transparent 1px)",
            backgroundSize: "28px 28px",
          }}
        />
        <div className="relative mx-auto max-w-screen-xl px-4 py-24 sm:px-6 sm:py-32 lg:px-8 lg:py-40">
          <div className="flex max-w-3xl flex-col gap-7">
            <div>
              <Badge variant="secondary" className="mb-5 font-mono text-xs tracking-wide">
                v1 API — Generally Available
              </Badge>
              <h1 className="text-4xl font-bold leading-tight tracking-tight text-foreground sm:text-5xl lg:text-[3.5rem]">
                AuthBox —{" "}
                <span className="text-muted-foreground">Enterprise</span>{" "}
                Authentication Platform
              </h1>
            </div>
            <p className="max-w-2xl text-lg leading-relaxed text-muted-foreground sm:text-xl">
              Multi-channel verification, TOTP, and MFA APIs for your applications.
              Integrate in minutes. Scale to millions.
            </p>
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
              <Button size="lg" render={<Link href="/register" />}>
                Get Started
                <ArrowRight className="ml-1 size-4" />
              </Button>
              <Button variant="outline" size="lg" render={<Link href="/docs" />}>
                Read Docs
              </Button>
            </div>
            <p className="text-sm text-muted-foreground">
              Free tier available. No credit card required.
            </p>
          </div>
        </div>
      </section>

      {/* Stats Section */}
      <section className="border-b border-border/60 bg-muted/20">
        <div className="mx-auto max-w-screen-xl px-4 py-10 sm:px-6 lg:px-8">
          <div className="grid grid-cols-2 gap-6 sm:grid-cols-4">
            {stats.map((stat) => {
              const Icon = stat.icon
              return (
                <div key={stat.label} className="flex flex-col items-start gap-1">
                  <Icon className="mb-1 size-4 text-muted-foreground" />
                  <span className="text-2xl font-bold tracking-tight text-foreground sm:text-3xl">
                    {stat.value}
                  </span>
                  <span className="text-xs text-muted-foreground">{stat.label}</span>
                </div>
              )
            })}
          </div>
        </div>
      </section>

      {/* Feature Cards */}
      <section className="border-b border-border/60">
        <div className="mx-auto max-w-screen-xl px-4 py-16 sm:px-6 lg:px-8 lg:py-24">
          <div className="mb-12 max-w-2xl">
            <h2 className="text-2xl font-bold tracking-tight text-foreground sm:text-3xl">
              Everything you need to add verification
            </h2>
            <p className="mt-3 text-base text-muted-foreground">
              A complete authentication toolkit — from single OTP to full MFA flows,
              all behind a consistent, well-documented API.
            </p>
          </div>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {features.map((feature) => {
              const Icon = feature.icon
              return (
                <Card key={feature.title} className="transition-shadow hover:shadow-md">
                  <CardHeader>
                    <div className="flex items-start justify-between">
                      <div className="flex size-9 items-center justify-center rounded-lg bg-muted ring-1 ring-border">
                        <Icon className="size-4 text-foreground" />
                      </div>
                      <Badge variant="outline" className="text-xs">
                        {feature.badge}
                      </Badge>
                    </div>
                    <CardTitle className="mt-3">{feature.title}</CardTitle>
                    <CardDescription>{feature.description}</CardDescription>
                  </CardHeader>
                  <CardContent />
                </Card>
              )
            })}
          </div>
        </div>
      </section>

      {/* Code Example Section */}
      <section className="border-b border-border/60 bg-muted/20">
        <div className="mx-auto max-w-screen-xl px-4 py-16 sm:px-6 lg:px-8 lg:py-24">
          <div className="mb-10 max-w-2xl">
            <h2 className="text-2xl font-bold tracking-tight text-foreground sm:text-3xl">
              Integrate in under 5 minutes
            </h2>
            <p className="mt-3 text-base text-muted-foreground">
              Two API calls. That&apos;s all it takes to add SMS, email, or WhatsApp
              verification to your application.
            </p>
          </div>

          <div className="grid gap-10 lg:grid-cols-2">
            {/* Send OTP */}
            <div className="flex flex-col gap-4">
              <div className="flex items-center gap-2.5">
                <div className="flex size-6 items-center justify-center rounded-full bg-foreground text-xs font-bold text-background">
                  1
                </div>
                <h3 className="text-base font-semibold text-foreground">Send an OTP</h3>
              </div>
              <CodeBlock code={sendOtpExample} language="bash" filename="terminal" />
              <div>
                <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                  Response
                </p>
                <CodeBlock code={sendOtpResponse} language="json" />
              </div>
            </div>

            {/* Verify OTP */}
            <div className="flex flex-col gap-4">
              <div className="flex items-center gap-2.5">
                <div className="flex size-6 items-center justify-center rounded-full bg-foreground text-xs font-bold text-background">
                  2
                </div>
                <h3 className="text-base font-semibold text-foreground">Verify the code</h3>
              </div>
              <CodeBlock code={verifyOtpExample} language="bash" filename="terminal" />
              <div>
                <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                  Response
                </p>
                <CodeBlock code={verifyOtpResponse} language="json" />
              </div>
            </div>
          </div>

          <div className="mt-10 flex flex-col gap-3 sm:flex-row">
            <Button render={<Link href="/docs/quickstart" />}>
              View Quick Start Guide
              <ArrowRight className="ml-1 size-4" />
            </Button>
            <Button variant="outline" render={<Link href="/playground" />}>
              Try the Playground
            </Button>
          </div>
        </div>
      </section>

      {/* CTA Section */}
      <section>
        <div className="mx-auto max-w-screen-xl px-4 py-16 sm:px-6 lg:px-8 lg:py-24">
          <div className="rounded-2xl bg-foreground px-8 py-14 text-center sm:px-14 lg:py-20">
            <h2 className="text-2xl font-bold tracking-tight text-background sm:text-3xl lg:text-4xl">
              Ready to add authentication to your app?
            </h2>
            <p className="mx-auto mt-4 max-w-xl text-base text-background/70 sm:text-lg">
              Create a free account, generate an API key, and send your first OTP in
              minutes. No credit card required.
            </p>
            <div className="mt-8 flex flex-col items-center justify-center gap-3 sm:flex-row">
              <Button
                size="lg"
                className="bg-background text-foreground hover:bg-background/90"
                render={<Link href="/register" />}
              >
                Create Free Account
                <ArrowRight className="ml-1 size-4" />
              </Button>
              <Button
                variant="ghost"
                size="lg"
                className="text-background/80 hover:bg-white/10 hover:text-background"
                render={<Link href="/docs/api-reference" />}
              >
                View API Reference
              </Button>
            </div>
          </div>
        </div>
      </section>
    </div>
  )
}
