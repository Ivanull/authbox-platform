import type { Metadata } from "next"
import { Badge } from "@/components/ui/badge"
import { Separator } from "@/components/ui/separator"
import { CodeBlock } from "@/components/code-block"

export const metadata: Metadata = {
  title: "Rate Limits",
  description:
    "AuthBox API rate limit tiers, per-destination throttling rules, and how to handle 429 responses.",
}

const tiers = [
  {
    tier: "Free",
    global: "60 req / min",
    otpSend: "5 per 10 min",
    otpCheck: "10 per 10 min",
    highlight: false,
  },
  {
    tier: "Starter",
    global: "120 req / min",
    otpSend: "10 per 10 min",
    otpCheck: "20 per 10 min",
    highlight: false,
  },
  {
    tier: "Business",
    global: "300 req / min",
    otpSend: "20 per 10 min",
    otpCheck: "50 per 10 min",
    highlight: true,
  },
  {
    tier: "Enterprise",
    global: "Custom",
    otpSend: "Custom",
    otpCheck: "Custom",
    highlight: false,
  },
]

const rateLimitedResponse = `HTTP/1.1 429 Too Many Requests
Content-Type: application/json
Retry-After: 47
X-RateLimit-Limit: 5
X-RateLimit-Remaining: 0
X-RateLimit-Reset: 1743082200

{
  "success": false,
  "error": {
    "code": "RATE_LIMITED",
    "message": "Too many OTP requests to this destination. Please wait before retrying.",
    "details": {
      "retryAfterSeconds": 47,
      "limitType": "per_destination",
      "destination": "+1415555****"
    }
  }
}`

const retryExample = `async function sendOtpWithRetry(
  apiKey: string,
  channel: string,
  destination: string,
  maxRetries = 3
) {
  for (let attempt = 0; attempt < maxRetries; attempt++) {
    const res = await fetch("https://api.authbox.io/api/v1/verify/send", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-API-Key": apiKey,
      },
      body: JSON.stringify({ channel, destination }),
    })

    if (res.status === 429) {
      const retryAfter = parseInt(res.headers.get("Retry-After") ?? "60", 10)
      console.warn(\`Rate limited. Retrying in \${retryAfter}s...\`)
      await new Promise((r) => setTimeout(r, retryAfter * 1000))
      continue
    }

    const data = await res.json()
    if (!res.ok) throw new Error(data.error?.message ?? "API error")
    return data
  }
  throw new Error("Max retries exceeded")
}`

export default function RateLimitsPage() {
  return (
    <div className="mx-auto max-w-3xl px-4 py-10 sm:px-6 lg:px-8 lg:py-16">
      {/* Header */}
      <div className="mb-10">
        <Badge variant="secondary" className="mb-4 font-mono text-xs">
          Security
        </Badge>
        <h1 className="text-3xl font-bold tracking-tight text-foreground sm:text-4xl">
          Rate Limits
        </h1>
        <p className="mt-4 text-base leading-relaxed text-muted-foreground">
          AuthBox enforces rate limits at multiple levels to prevent abuse and ensure
          fair usage. Limits are applied per API key, per destination, and globally per
          tenant.
        </p>
      </div>

      {/* Tiers table */}
      <div className="mb-10">
        <h2 className="mb-4 text-lg font-semibold text-foreground">Limit Tiers</h2>
        <div className="overflow-x-auto rounded-xl border border-border">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-border bg-muted/50">
                <th className="px-5 py-3 text-left text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                  Tier
                </th>
                <th className="px-5 py-3 text-left text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                  Global (req / min)
                </th>
                <th className="px-5 py-3 text-left text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                  OTP Send (per destination)
                </th>
                <th className="px-5 py-3 text-left text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                  OTP Check (per IP)
                </th>
              </tr>
            </thead>
            <tbody>
              {tiers.map((row, i) => (
                <tr
                  key={row.tier}
                  className={[
                    i < tiers.length - 1 ? "border-b border-border" : "",
                    row.highlight ? "bg-muted/40" : "",
                  ].join(" ")}
                >
                  <td className="px-5 py-3.5">
                    <div className="flex items-center gap-2">
                      <span className="font-medium text-foreground">{row.tier}</span>
                      {row.highlight && (
                        <Badge variant="secondary" className="text-xs">
                          Popular
                        </Badge>
                      )}
                    </div>
                  </td>
                  <td className="px-5 py-3.5 font-mono text-xs text-foreground">
                    {row.global}
                  </td>
                  <td className="px-5 py-3.5 font-mono text-xs text-foreground">
                    {row.otpSend}
                  </td>
                  <td className="px-5 py-3.5 font-mono text-xs text-foreground">
                    {row.otpCheck}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="mt-3 text-xs text-muted-foreground">
          Limits apply per tenant workspace and reset on a rolling window basis. Contact
          sales for Enterprise pricing and custom limits.
        </p>
      </div>

      <Separator className="mb-10" />

      {/* Limit types */}
      <div className="mb-10">
        <h2 className="mb-6 text-lg font-semibold text-foreground">Limit Types</h2>
        <div className="grid gap-4 sm:grid-cols-3">
          {[
            {
              name: "Global",
              desc: "Applies to all requests across your entire tenant per minute. Shared across all API keys.",
            },
            {
              name: "Per Destination",
              desc: "Limits OTP sends to the same phone number or email address within a 10-minute sliding window.",
            },
            {
              name: "Per IP (OTP Check)",
              desc: "Limits code check attempts from the same client IP to prevent brute-force guessing attacks.",
            },
          ].map((item) => (
            <div
              key={item.name}
              className="rounded-xl border border-border bg-card p-4"
            >
              <p className="mb-1.5 text-sm font-semibold text-foreground">{item.name}</p>
              <p className="text-xs leading-relaxed text-muted-foreground">{item.desc}</p>
            </div>
          ))}
        </div>
      </div>

      <Separator className="mb-10" />

      {/* 429 response */}
      <div className="mb-10">
        <h2 className="mb-2 text-lg font-semibold text-foreground">
          429 Too Many Requests
        </h2>
        <p className="mb-5 text-sm leading-relaxed text-muted-foreground">
          When a rate limit is exceeded, the API returns a{" "}
          <code className="rounded bg-muted px-1.5 py-0.5 font-mono text-xs text-foreground">
            429
          </code>{" "}
          status with a{" "}
          <code className="rounded bg-muted px-1.5 py-0.5 font-mono text-xs text-foreground">
            Retry-After
          </code>{" "}
          header indicating how many seconds to wait before retrying. Always respect
          this header — hammering a rate-limited endpoint will not help.
        </p>
        <CodeBlock code={rateLimitedResponse} language="http" filename="HTTP Response" />
      </div>

      <Separator className="mb-10" />

      {/* Response headers */}
      <div className="mb-10">
        <h2 className="mb-4 text-lg font-semibold text-foreground">
          Rate Limit Response Headers
        </h2>
        <div className="overflow-x-auto rounded-xl border border-border">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-border bg-muted/50">
                <th className="px-4 py-2.5 text-left text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                  Header
                </th>
                <th className="px-4 py-2.5 text-left text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                  Description
                </th>
              </tr>
            </thead>
            <tbody>
              {[
                {
                  header: "X-RateLimit-Limit",
                  desc: "Maximum number of requests allowed in the current window.",
                },
                {
                  header: "X-RateLimit-Remaining",
                  desc: "Number of requests remaining in the current window.",
                },
                {
                  header: "X-RateLimit-Reset",
                  desc: "Unix timestamp when the current window resets.",
                },
                {
                  header: "Retry-After",
                  desc: "Seconds to wait before retrying. Only present on 429 responses.",
                },
              ].map((row, i, arr) => (
                <tr
                  key={row.header}
                  className={i < arr.length - 1 ? "border-b border-border" : ""}
                >
                  <td className="px-4 py-3 font-mono text-xs text-foreground">
                    {row.header}
                  </td>
                  <td className="px-4 py-3 text-xs text-muted-foreground">{row.desc}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <Separator className="mb-10" />

      {/* Retry example */}
      <div className="mb-10">
        <h2 className="mb-2 text-lg font-semibold text-foreground">
          Handling 429 in Your Code
        </h2>
        <p className="mb-5 text-sm leading-relaxed text-muted-foreground">
          Read the{" "}
          <code className="rounded bg-muted px-1.5 py-0.5 font-mono text-xs text-foreground">
            Retry-After
          </code>{" "}
          header and delay your retry by exactly that many seconds. Do not use
          fixed-interval polling — use the value from the header.
        </p>
        <CodeBlock
          code={retryExample}
          language="typescript"
          filename="sendOtpWithRetry.ts"
          showLineNumbers
        />
      </div>

      <Separator className="mb-10" />

      {/* Best practices */}
      <div>
        <h2 className="mb-4 text-lg font-semibold text-foreground">Best Practices</h2>
        <ul className="space-y-3">
          {[
            "Cache the verificationId on your backend — don't call send twice for the same user action.",
            "Add client-side debouncing to prevent users from hammering the Resend button.",
            "Use Idempotency-Key headers for send requests to safely retry without double-sending.",
            "On 429, surface a clear UI message to the user — don't silently retry in a tight loop.",
            "Monitor your X-RateLimit-Remaining headers and alert before you hit the wall.",
            "For high-volume use cases, contact us about Enterprise limits and dedicated infrastructure.",
          ].map((tip, i) => (
            <li key={i} className="flex items-start gap-3 text-sm text-muted-foreground">
              <span className="mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full bg-muted text-xs font-semibold text-foreground">
                {i + 1}
              </span>
              {tip}
            </li>
          ))}
        </ul>
      </div>
    </div>
  )
}
