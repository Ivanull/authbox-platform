import type { Metadata } from "next"
import type React from "react"
import Link from "next/link"
import { ArrowRight, CheckCircle2, ExternalLink } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { Separator } from "@/components/ui/separator"
import { CodeBlock } from "@/components/code-block"

export const metadata: Metadata = {
  title: "Quick Start",
  description: "Get from zero to your first verified OTP in under 5 minutes with AuthBox.",
}

const step1CreateAccount = `# Visit https://authbox.io/register to create your free account.
# You'll need to provide:
#   - Your name
#   - Work email address
#   - A password (min. 8 characters)
#   - Your organization name (used as your tenant slug)`

const step3SendOtp = `curl -X POST https://api.authbox.io/api/v1/verify/send \\
  -H "Content-Type: application/json" \\
  -H "X-API-Key: YOUR_API_KEY" \\
  -d '{
    "channel": "sms",
    "destination": "+14155552671"
  }'`

const step3Response = `{
  "success": true,
  "data": {
    "verificationId": "ver_01HZ2X9K4QRST8ABCD",
    "channel": "sms",
    "status": "PENDING",
    "expiresAt": "2026-03-26T12:15:00Z"
  }
}`

const step4VerifyOtp = `curl -X POST https://api.authbox.io/api/v1/verify/check \\
  -H "Content-Type: application/json" \\
  -H "X-API-Key: YOUR_API_KEY" \\
  -d '{
    "verificationId": "ver_01HZ2X9K4QRST8ABCD",
    "code": "482917"
  }'`

const step4Response = `{
  "success": true,
  "data": {
    "verificationId": "ver_01HZ2X9K4QRST8ABCD",
    "status": "VERIFIED",
    "channel": "sms"
  }
}`

const step4Error = `{
  "success": false,
  "error": {
    "code": "INVALID_CODE",
    "message": "The provided code is incorrect or has expired.",
    "details": null
  }
}`

interface StepProps {
  number: number
  title: string
  children: React.ReactNode
}

function Step({ number, title, children }: StepProps) {
  return (
    <div className="relative flex gap-6">
      {/* Step connector line */}
      <div className="flex flex-col items-center">
        <div className="flex size-8 shrink-0 items-center justify-center rounded-full bg-foreground text-sm font-bold text-background">
          {number}
        </div>
        <div className="mt-2 w-px flex-1 bg-border" />
      </div>
      {/* Step content */}
      <div className="flex-1 pb-12">
        <h2 className="mb-4 text-lg font-semibold text-foreground">{title}</h2>
        {children}
      </div>
    </div>
  )
}

export default function QuickStartPage() {
  return (
    <div className="mx-auto max-w-3xl px-4 py-10 sm:px-6 lg:px-8 lg:py-16">
      {/* Header */}
      <div className="mb-10">
        <div className="mb-4 flex items-center gap-2">
          <Badge variant="secondary" className="font-mono text-xs">
            Quick Start
          </Badge>
          <span className="text-xs text-muted-foreground">~5 min read</span>
        </div>
        <h1 className="text-3xl font-bold tracking-tight text-foreground sm:text-4xl">
          Send your first OTP
        </h1>
        <p className="mt-4 text-base leading-relaxed text-muted-foreground">
          This guide walks you through creating an account, generating an API key, and
          sending your first verified one-time password — all in under 5 minutes.
        </p>
      </div>

      {/* Prerequisites */}
      <div className="mb-10 rounded-xl border border-border bg-muted/30 p-5">
        <p className="mb-3 text-sm font-semibold text-foreground">Prerequisites</p>
        <ul className="space-y-2">
          {[
            "A terminal with curl available",
            "A phone number or email address to test with",
            "5 minutes",
          ].map((item) => (
            <li key={item} className="flex items-center gap-2 text-sm text-muted-foreground">
              <CheckCircle2 className="size-4 shrink-0 text-foreground" />
              {item}
            </li>
          ))}
        </ul>
      </div>

      <Separator className="mb-10" />

      {/* Steps */}
      <div>
        {/* Step 1 */}
        <Step number={1} title="Create an account">
          <p className="mb-4 text-sm leading-relaxed text-muted-foreground">
            Start by creating a free AuthBox account. Your account includes one tenant
            workspace, a free-tier API quota, and access to the admin dashboard.
          </p>
          <CodeBlock code={step1CreateAccount} language="bash" />
          <div className="mt-4">
            <Button render={<Link href="/register" target="_blank" />}>
              Create Account
              <ExternalLink className="ml-1 size-3.5" />
            </Button>
          </div>
        </Step>

        {/* Step 2 */}
        <Step number={2} title="Generate an API key">
          <p className="mb-4 text-sm leading-relaxed text-muted-foreground">
            After signing in, navigate to{" "}
            <strong className="font-medium text-foreground">
              Settings &rarr; API Keys
            </strong>{" "}
            in the admin dashboard. Click{" "}
            <strong className="font-medium text-foreground">Create API Key</strong>,
            give it a name (e.g. &ldquo;development&rdquo;), and copy the key — it is
            only shown once.
          </p>

          {/* Admin UI screenshot placeholder */}
          <div className="overflow-hidden rounded-xl border border-border bg-muted">
            <div className="border-b border-border/60 bg-muted/60 px-4 py-2">
              <div className="flex items-center gap-1.5">
                <span className="size-2.5 rounded-full bg-border" />
                <span className="size-2.5 rounded-full bg-border" />
                <span className="size-2.5 rounded-full bg-border" />
                <span className="ml-2 text-xs text-muted-foreground">
                  AuthBox Admin — Settings / API Keys
                </span>
              </div>
            </div>
            <div className="p-6">
              <div className="mb-4 flex items-center justify-between">
                <div>
                  <p className="text-sm font-medium text-foreground">API Keys</p>
                  <p className="text-xs text-muted-foreground">
                    Manage keys for the default workspace
                  </p>
                </div>
                <div className="rounded-md bg-foreground px-3 py-1.5 text-xs font-medium text-background">
                  + Create API Key
                </div>
              </div>
              <div className="rounded-lg border border-border bg-background p-3">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-3">
                    <div className="size-2 rounded-full bg-green-500" />
                    <div>
                      <p className="text-xs font-medium text-foreground">development</p>
                      <p className="font-mono text-xs text-muted-foreground">
                        ak_live_••••••••••••ab3f
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 text-xs text-muted-foreground">
                    <span>Created Mar 26, 2026</span>
                    <span className="rounded bg-muted px-1.5 py-0.5">Copy</span>
                  </div>
                </div>
              </div>
            </div>
          </div>

          <div className="mt-4 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 dark:border-amber-900/50 dark:bg-amber-950/30">
            <p className="text-sm text-amber-800 dark:text-amber-300">
              <strong className="font-semibold">Security note:</strong> Store your API key
              in an environment variable. Never commit it to version control or expose it
              in client-side code.
            </p>
          </div>
        </Step>

        {/* Step 3 */}
        <Step number={3} title="Send your first OTP">
          <p className="mb-4 text-sm leading-relaxed text-muted-foreground">
            Replace{" "}
            <code className="rounded bg-muted px-1.5 py-0.5 font-mono text-xs text-foreground">
              YOUR_API_KEY
            </code>{" "}
            with the key you just created, and{" "}
            <code className="rounded bg-muted px-1.5 py-0.5 font-mono text-xs text-foreground">
              +14155552671
            </code>{" "}
            with your own phone number. The{" "}
            <code className="rounded bg-muted px-1.5 py-0.5 font-mono text-xs text-foreground">
              channel
            </code>{" "}
            can be{" "}
            <code className="rounded bg-muted px-1.5 py-0.5 font-mono text-xs text-foreground">
              sms
            </code>
            ,{" "}
            <code className="rounded bg-muted px-1.5 py-0.5 font-mono text-xs text-foreground">
              email
            </code>
            , or{" "}
            <code className="rounded bg-muted px-1.5 py-0.5 font-mono text-xs text-foreground">
              whatsapp
            </code>
            .
          </p>
          <CodeBlock code={step3SendOtp} language="bash" filename="terminal" />
          <div className="mt-4">
            <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              Response
            </p>
            <CodeBlock code={step3Response} language="json" />
          </div>
          <p className="mt-4 text-sm text-muted-foreground">
            Copy the{" "}
            <code className="rounded bg-muted px-1.5 py-0.5 font-mono text-xs text-foreground">
              verificationId
            </code>{" "}
            from the response. You&apos;ll need it in the next step.
          </p>
        </Step>

        {/* Step 4 */}
        <Step number={4} title="Verify the OTP">
          <p className="mb-4 text-sm leading-relaxed text-muted-foreground">
            When your user enters the code they received, call the check endpoint with
            the{" "}
            <code className="rounded bg-muted px-1.5 py-0.5 font-mono text-xs text-foreground">
              verificationId
            </code>{" "}
            and the submitted{" "}
            <code className="rounded bg-muted px-1.5 py-0.5 font-mono text-xs text-foreground">
              code
            </code>
            .
          </p>
          <CodeBlock code={step4VerifyOtp} language="bash" filename="terminal" />
          <div className="mt-4">
            <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              Success response
            </p>
            <CodeBlock code={step4Response} language="json" />
          </div>
          <div className="mt-4">
            <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              Error response (wrong code)
            </p>
            <CodeBlock code={step4Error} language="json" />
          </div>
          <p className="mt-4 text-sm text-muted-foreground">
            A{" "}
            <code className="rounded bg-muted px-1.5 py-0.5 font-mono text-xs text-foreground">
              status
            </code>{" "}
            of{" "}
            <code className="rounded bg-muted px-1.5 py-0.5 font-mono text-xs text-foreground">
              VERIFIED
            </code>{" "}
            means the user successfully proved ownership of the destination. Trust it
            and complete your auth flow.
          </p>
        </Step>

        {/* Step 5 */}
        <div className="relative flex gap-6">
          <div className="flex flex-col items-center">
            <div className="flex size-8 shrink-0 items-center justify-center rounded-full bg-foreground text-sm font-bold text-background">
              5
            </div>
          </div>
          <div className="flex-1 pb-4">
            <h2 className="mb-4 text-lg font-semibold text-foreground">Next steps</h2>
            <p className="mb-6 text-sm leading-relaxed text-muted-foreground">
              You&apos;ve sent and verified your first OTP. Here&apos;s where to go next:
            </p>
            <div className="grid gap-3 sm:grid-cols-2">
              {[
                {
                  href: "/docs/api-reference",
                  title: "Full API Reference",
                  desc: "All endpoints, request/response schemas, and error codes.",
                },
                {
                  href: "/docs/rate-limits",
                  title: "Rate Limits",
                  desc: "Understand throttling tiers and handle 429 responses.",
                },
                {
                  href: "/playground",
                  title: "API Playground",
                  desc: "Test the API interactively in your browser.",
                },
                {
                  href: "/register",
                  title: "Admin Dashboard",
                  desc: "View audit logs, manage API keys, and monitor usage.",
                },
              ].map((item) => (
                <Link
                  key={item.href}
                  href={item.href}
                  className="group flex items-start gap-3 rounded-xl border border-border bg-card p-4 transition-all hover:border-foreground/20 hover:shadow-sm"
                >
                  <div className="flex-1">
                    <p className="text-sm font-medium text-foreground group-hover:underline group-hover:underline-offset-2">
                      {item.title}
                    </p>
                    <p className="mt-0.5 text-xs text-muted-foreground">{item.desc}</p>
                  </div>
                  <ArrowRight className="mt-0.5 size-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5" />
                </Link>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
