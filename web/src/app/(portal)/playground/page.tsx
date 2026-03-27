"use client"

import * as React from "react"
import { Send, CheckCircle2, Key, AlertCircle, Loader2, ChevronDown, ChevronUp } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs"
import { Badge } from "@/components/ui/badge"
import { Separator } from "@/components/ui/separator"
import { CodeBlock } from "@/components/code-block"
import { verifyApi, ApiClientError } from "@/lib/api"

// ─── Types ──────────────────────────────────────────────────────────────────

type Channel = "sms" | "email"

interface SendResult {
  verificationId: string
  channel: string
  status: string
  expiresAt: string
}

interface CheckResult {
  verificationId: string
  status: string
  channel: string
}

type PlaygroundResult<T> =
  | { state: "idle" }
  | { state: "loading" }
  | { state: "success"; data: T; raw: string }
  | { state: "error"; message: string; code?: string; raw: string }

// ─── Subcomponents ──────────────────────────────────────────────────────────

function StatusBadge({ status }: { status: string }) {
  const colorMap: Record<string, string> = {
    VERIFIED: "bg-green-100 text-green-700 dark:bg-green-950 dark:text-green-300",
    PENDING: "bg-blue-100 text-blue-700 dark:bg-blue-950 dark:text-blue-300",
    FAILED: "bg-red-100 text-red-700 dark:bg-red-950 dark:text-red-300",
    EXPIRED: "bg-zinc-100 text-zinc-600 dark:bg-zinc-900 dark:text-zinc-400",
  }
  return (
    <span
      className={`inline-flex items-center rounded px-2 py-0.5 font-mono text-xs font-semibold ${colorMap[status] ?? "bg-muted text-muted-foreground"}`}
    >
      {status}
    </span>
  )
}

interface RequestPanelProps {
  method: string
  path: string
  apiKey: string
  body?: object
}

function RequestPanel({ method, path, apiKey, body }: RequestPanelProps) {
  const [expanded, setExpanded] = React.useState(false)

  const display = `${method} https://api.authbox.io/api/v1${path}
X-API-Key: ${apiKey ? apiKey.slice(0, 8) + "••••••••" : "<YOUR_API_KEY>"}
Content-Type: application/json

${body ? JSON.stringify(body, null, 2) : ""}`

  return (
    <div className="rounded-xl border border-border bg-muted/30">
      <button
        type="button"
        onClick={() => setExpanded((v) => !v)}
        className="flex w-full items-center justify-between px-4 py-3 text-left"
      >
        <div className="flex items-center gap-2">
          <span className="font-mono text-xs font-semibold text-green-600 dark:text-green-400">
            {method}
          </span>
          <span className="font-mono text-xs text-muted-foreground">/api/v1{path}</span>
        </div>
        {expanded ? (
          <ChevronUp className="size-4 text-muted-foreground" />
        ) : (
          <ChevronDown className="size-4 text-muted-foreground" />
        )}
      </button>
      {expanded && (
        <div className="border-t border-border">
          <pre className="overflow-x-auto p-4 font-mono text-xs text-foreground">
            {display}
          </pre>
        </div>
      )}
    </div>
  )
}

// ─── Main playground component ──────────────────────────────────────────────

export default function PlaygroundPage() {
  const [apiKey, setApiKey] = React.useState("")
  const [activeTab, setActiveTab] = React.useState("send")

  // Send OTP state
  const [channel, setChannel] = React.useState<Channel>("sms")
  const [destination, setDestination] = React.useState("")
  const [sendResult, setSendResult] =
    React.useState<PlaygroundResult<SendResult>>({ state: "idle" })

  // Verify OTP state
  const [verificationId, setVerificationId] = React.useState("")
  const [code, setCode] = React.useState("")
  const [checkResult, setCheckResult] =
    React.useState<PlaygroundResult<CheckResult>>({ state: "idle" })

  // ── Send OTP handler ──
  async function handleSend(e: React.FormEvent) {
    e.preventDefault()
    if (!apiKey.trim()) return
    setSendResult({ state: "loading" })

    try {
      const result = await verifyApi.send(apiKey, { channel, destination }) as SendResult
      const raw = JSON.stringify(
        { success: true, data: result },
        null,
        2,
      )
      setSendResult({ state: "success", data: result, raw })
      // Auto-fill verification ID in the verify tab
      if (result.verificationId) {
        setVerificationId(result.verificationId)
      }
    } catch (err) {
      if (err instanceof ApiClientError) {
        setSendResult({
          state: "error",
          message: err.error.message,
          code: err.error.code,
          raw: JSON.stringify({ success: false, error: err.error }, null, 2),
        })
      } else {
        setSendResult({
          state: "error",
          message: "Network error — is the API reachable?",
          raw: JSON.stringify(
            { success: false, error: { code: "NETWORK_ERROR", message: "Network error" } },
            null,
            2,
          ),
        })
      }
    }
  }

  // ── Verify OTP handler ──
  async function handleCheck(e: React.FormEvent) {
    e.preventDefault()
    if (!apiKey.trim()) return
    setCheckResult({ state: "loading" })

    try {
      const result = await verifyApi.check(apiKey, { verificationId, code }) as CheckResult
      const raw = JSON.stringify({ success: true, data: result }, null, 2)
      setCheckResult({ state: "success", data: result, raw })
    } catch (err) {
      if (err instanceof ApiClientError) {
        setCheckResult({
          state: "error",
          message: err.error.message,
          code: err.error.code,
          raw: JSON.stringify({ success: false, error: err.error }, null, 2),
        })
      } else {
        setCheckResult({
          state: "error",
          message: "Network error — is the API reachable?",
          raw: JSON.stringify(
            { success: false, error: { code: "NETWORK_ERROR", message: "Network error" } },
            null,
            2,
          ),
        })
      }
    }
  }

  const noApiKey = !apiKey.trim()

  return (
    <div className="mx-auto max-w-4xl px-4 py-10 sm:px-6 lg:px-8 lg:py-16">
      {/* Header */}
      <div className="mb-8">
        <Badge variant="secondary" className="mb-4 font-mono text-xs">
          Playground
        </Badge>
        <h1 className="text-3xl font-bold tracking-tight text-foreground sm:text-4xl">
          API Playground
        </h1>
        <p className="mt-3 text-base text-muted-foreground">
          Test the AuthBox Verification API directly from your browser. Enter your API
          key and try sending and verifying an OTP.
        </p>
      </div>

      {/* API Key input */}
      <div className="mb-8 rounded-xl border border-border bg-card p-5">
        <div className="flex items-center gap-2 mb-4">
          <Key className="size-4 text-muted-foreground" />
          <p className="text-sm font-semibold text-foreground">API Key</p>
          <Badge variant="outline" className="ml-auto text-xs">
            Not stored
          </Badge>
        </div>
        <div className="flex gap-3">
          <Input
            type="password"
            value={apiKey}
            onChange={(e) => setApiKey(e.target.value)}
            placeholder="ak_live_••••••••••••••••"
            className="font-mono text-sm"
            autoComplete="off"
            spellCheck={false}
          />
        </div>
        {noApiKey && (
          <p className="mt-2 text-xs text-muted-foreground">
            Enter your API key to enable the playground.{" "}
            <a href="/register" className="text-foreground underline underline-offset-2">
              Get one free
            </a>
            .
          </p>
        )}
      </div>

      <Separator className="mb-8" />

      {/* Tabs */}
      <Tabs value={activeTab} onValueChange={setActiveTab}>
        <TabsList className="mb-8">
          <TabsTrigger value="send">
            <Send className="mr-1.5 size-3.5" />
            Send OTP
          </TabsTrigger>
          <TabsTrigger value="verify">
            <CheckCircle2 className="mr-1.5 size-3.5" />
            Verify OTP
          </TabsTrigger>
        </TabsList>

        {/* ── Send OTP Tab ── */}
        <TabsContent value="send">
          <div className="grid gap-8 lg:grid-cols-2">
            {/* Form */}
            <div>
              <form onSubmit={handleSend} className="flex flex-col gap-5">
                {/* Channel selector */}
                <div className="flex flex-col gap-2">
                  <Label className="text-sm font-medium">Channel</Label>
                  <div className="flex gap-2">
                    {(["sms", "email"] as Channel[]).map((ch) => (
                      <button
                        key={ch}
                        type="button"
                        onClick={() => {
                          setChannel(ch)
                          setDestination("")
                        }}
                        className={`flex-1 rounded-lg border px-3 py-2 text-sm font-medium capitalize transition-colors ${
                          channel === ch
                            ? "border-foreground bg-foreground text-background"
                            : "border-border bg-background text-muted-foreground hover:border-foreground/30 hover:text-foreground"
                        }`}
                      >
                        {ch === "sms" ? "SMS" : "Email"}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Destination */}
                <div className="flex flex-col gap-2">
                  <Label htmlFor="destination" className="text-sm font-medium">
                    Destination
                  </Label>
                  <Input
                    id="destination"
                    type={channel === "email" ? "email" : "tel"}
                    value={destination}
                    onChange={(e) => setDestination(e.target.value)}
                    placeholder={channel === "email" ? "user@example.com" : "+14155552671"}
                    className="font-mono text-sm"
                    required
                    autoComplete="off"
                  />
                  <p className="text-xs text-muted-foreground">
                    {channel === "sms"
                      ? "E.164 format: +[country code][number]"
                      : "A valid email address"}
                  </p>
                </div>

                <Button
                  type="submit"
                  disabled={noApiKey || !destination || sendResult.state === "loading"}
                  className="w-full"
                >
                  {sendResult.state === "loading" ? (
                    <>
                      <Loader2 className="mr-2 size-4 animate-spin" />
                      Sending...
                    </>
                  ) : (
                    <>
                      <Send className="mr-2 size-4" />
                      Send OTP
                    </>
                  )}
                </Button>
              </form>

              {/* Request panel */}
              <div className="mt-5">
                <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                  Request
                </p>
                <RequestPanel
                  method="POST"
                  path="/verify/send"
                  apiKey={apiKey}
                  body={destination ? { channel, destination } : undefined}
                />
              </div>
            </div>

            {/* Response panel */}
            <div>
              <p className="mb-3 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                Response
              </p>

              {sendResult.state === "idle" && (
                <div className="flex h-48 items-center justify-center rounded-xl border border-dashed border-border bg-muted/20">
                  <p className="text-sm text-muted-foreground">
                    Response will appear here
                  </p>
                </div>
              )}

              {sendResult.state === "loading" && (
                <div className="flex h-48 items-center justify-center rounded-xl border border-border bg-muted/20">
                  <Loader2 className="size-5 animate-spin text-muted-foreground" />
                </div>
              )}

              {sendResult.state === "success" && (
                <div className="flex flex-col gap-3">
                  <div className="flex items-center gap-2 rounded-lg border border-green-200 bg-green-50 px-4 py-2.5 dark:border-green-900/50 dark:bg-green-950/30">
                    <CheckCircle2 className="size-4 text-green-600 dark:text-green-400" />
                    <span className="text-sm font-medium text-green-700 dark:text-green-300">
                      OTP sent successfully
                    </span>
                    <StatusBadge status={sendResult.data.status} />
                  </div>
                  <div className="rounded-xl border border-border bg-card p-3 text-xs">
                    <div className="grid grid-cols-2 gap-y-2">
                      <span className="text-muted-foreground">Verification ID</span>
                      <span className="font-mono text-foreground break-all">
                        {sendResult.data.verificationId}
                      </span>
                      <span className="text-muted-foreground">Channel</span>
                      <span className="font-mono text-foreground">{sendResult.data.channel}</span>
                      <span className="text-muted-foreground">Expires</span>
                      <span className="font-mono text-foreground">
                        {new Date(sendResult.data.expiresAt).toLocaleTimeString()}
                      </span>
                    </div>
                  </div>
                  <CodeBlock code={sendResult.raw} language="json" />
                  <p className="text-xs text-muted-foreground">
                    The verification ID has been auto-filled in the Verify tab.
                  </p>
                </div>
              )}

              {sendResult.state === "error" && (
                <div className="flex flex-col gap-3">
                  <div className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-4 py-2.5 dark:border-red-900/50 dark:bg-red-950/30">
                    <AlertCircle className="mt-0.5 size-4 shrink-0 text-red-600 dark:text-red-400" />
                    <div>
                      <p className="text-sm font-medium text-red-700 dark:text-red-300">
                        {sendResult.code && (
                          <span className="font-mono">{sendResult.code}: </span>
                        )}
                        {sendResult.message}
                      </p>
                    </div>
                  </div>
                  <CodeBlock code={sendResult.raw} language="json" />
                </div>
              )}
            </div>
          </div>
        </TabsContent>

        {/* ── Verify OTP Tab ── */}
        <TabsContent value="verify">
          <div className="grid gap-8 lg:grid-cols-2">
            {/* Form */}
            <div>
              <form onSubmit={handleCheck} className="flex flex-col gap-5">
                {/* Verification ID */}
                <div className="flex flex-col gap-2">
                  <Label htmlFor="verificationId" className="text-sm font-medium">
                    Verification ID
                  </Label>
                  <Input
                    id="verificationId"
                    type="text"
                    value={verificationId}
                    onChange={(e) => setVerificationId(e.target.value)}
                    placeholder="ver_01HZ2X9K4QRST8ABCD"
                    className="font-mono text-sm"
                    required
                    autoComplete="off"
                    spellCheck={false}
                  />
                  <p className="text-xs text-muted-foreground">
                    Auto-filled when you send an OTP from the Send tab.
                  </p>
                </div>

                {/* OTP Code */}
                <div className="flex flex-col gap-2">
                  <Label htmlFor="code" className="text-sm font-medium">
                    OTP Code
                  </Label>
                  <Input
                    id="code"
                    type="text"
                    inputMode="numeric"
                    value={code}
                    onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
                    placeholder="6-digit code"
                    className="font-mono text-xl tracking-[0.5em] text-center"
                    maxLength={6}
                    required
                    autoComplete="one-time-code"
                  />
                  <p className="text-xs text-muted-foreground">
                    Enter the 6-digit code sent to the destination.
                  </p>
                </div>

                <Button
                  type="submit"
                  disabled={
                    noApiKey ||
                    !verificationId ||
                    code.length !== 6 ||
                    checkResult.state === "loading"
                  }
                  className="w-full"
                >
                  {checkResult.state === "loading" ? (
                    <>
                      <Loader2 className="mr-2 size-4 animate-spin" />
                      Verifying...
                    </>
                  ) : (
                    <>
                      <CheckCircle2 className="mr-2 size-4" />
                      Verify OTP
                    </>
                  )}
                </Button>
              </form>

              {/* Request panel */}
              <div className="mt-5">
                <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                  Request
                </p>
                <RequestPanel
                  method="POST"
                  path="/verify/check"
                  apiKey={apiKey}
                  body={
                    verificationId && code
                      ? { verificationId, code }
                      : undefined
                  }
                />
              </div>
            </div>

            {/* Response panel */}
            <div>
              <p className="mb-3 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                Response
              </p>

              {checkResult.state === "idle" && (
                <div className="flex h-48 items-center justify-center rounded-xl border border-dashed border-border bg-muted/20">
                  <p className="text-sm text-muted-foreground">
                    Response will appear here
                  </p>
                </div>
              )}

              {checkResult.state === "loading" && (
                <div className="flex h-48 items-center justify-center rounded-xl border border-border bg-muted/20">
                  <Loader2 className="size-5 animate-spin text-muted-foreground" />
                </div>
              )}

              {checkResult.state === "success" && (
                <div className="flex flex-col gap-3">
                  <div
                    className={`flex items-center gap-2 rounded-lg border px-4 py-2.5 ${
                      checkResult.data.status === "VERIFIED"
                        ? "border-green-200 bg-green-50 dark:border-green-900/50 dark:bg-green-950/30"
                        : "border-amber-200 bg-amber-50 dark:border-amber-900/50 dark:bg-amber-950/30"
                    }`}
                  >
                    <CheckCircle2
                      className={`size-4 ${checkResult.data.status === "VERIFIED" ? "text-green-600 dark:text-green-400" : "text-amber-600 dark:text-amber-400"}`}
                    />
                    <span
                      className={`text-sm font-medium ${checkResult.data.status === "VERIFIED" ? "text-green-700 dark:text-green-300" : "text-amber-700 dark:text-amber-300"}`}
                    >
                      {checkResult.data.status === "VERIFIED"
                        ? "Verification successful"
                        : "Verification complete"}
                    </span>
                    <StatusBadge status={checkResult.data.status} />
                  </div>
                  <div className="rounded-xl border border-border bg-card p-3 text-xs">
                    <div className="grid grid-cols-2 gap-y-2">
                      <span className="text-muted-foreground">Verification ID</span>
                      <span className="font-mono text-foreground break-all">
                        {checkResult.data.verificationId}
                      </span>
                      <span className="text-muted-foreground">Status</span>
                      <StatusBadge status={checkResult.data.status} />
                      <span className="text-muted-foreground">Channel</span>
                      <span className="font-mono text-foreground">{checkResult.data.channel}</span>
                    </div>
                  </div>
                  <CodeBlock code={checkResult.raw} language="json" />
                </div>
              )}

              {checkResult.state === "error" && (
                <div className="flex flex-col gap-3">
                  <div className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-4 py-2.5 dark:border-red-900/50 dark:bg-red-950/30">
                    <AlertCircle className="mt-0.5 size-4 shrink-0 text-red-600 dark:text-red-400" />
                    <div>
                      <p className="text-sm font-medium text-red-700 dark:text-red-300">
                        {checkResult.code && (
                          <span className="font-mono">{checkResult.code}: </span>
                        )}
                        {checkResult.message}
                      </p>
                    </div>
                  </div>
                  <CodeBlock code={checkResult.raw} language="json" />
                </div>
              )}
            </div>
          </div>
        </TabsContent>
      </Tabs>

      {/* Disclaimer */}
      <div className="mt-12 rounded-xl border border-border bg-muted/30 p-4">
        <p className="text-xs leading-relaxed text-muted-foreground">
          <strong className="font-medium text-foreground">Security note:</strong> Your
          API key is used only for this session and is never stored, logged, or sent to
          any third-party service. Requests go directly from your browser to the AuthBox
          API. Use a test-mode key (
          <code className="font-mono">ak_test_...</code>) for playground testing.
        </p>
      </div>
    </div>
  )
}
