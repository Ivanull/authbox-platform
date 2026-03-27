"use client"

import * as React from "react"
import Link from "next/link"
import { cn } from "@/lib/utils"

const tocItems = [
  { id: "authentication", label: "Authentication", level: 1 },
  { id: "auth-register", label: "POST /auth/register", level: 2 },
  { id: "auth-login", label: "POST /auth/login", level: 2 },
  { id: "auth-refresh", label: "POST /auth/refresh", level: 2 },
  { id: "auth-logout", label: "POST /auth/logout", level: 2 },
  { id: "verification", label: "Verification", level: 1 },
  { id: "send-otp", label: "POST /verify/send", level: 2 },
  { id: "check-otp", label: "POST /verify/check", level: 2 },
  { id: "verification-status", label: "GET /verify/:id/status", level: 2 },
  { id: "admin", label: "Admin API", level: 1 },
  { id: "admin-dashboard", label: "GET /admin/dashboard", level: 2 },
  { id: "admin-audit-logs", label: "GET /admin/audit-logs", level: 2 },
  { id: "admin-verification-stats", label: "GET /admin/verification-stats", level: 2 },
  { id: "api-keys", label: "API Keys", level: 1 },
  { id: "api-keys-create", label: "POST /admin/api-keys", level: 2 },
  { id: "api-keys-list", label: "GET /admin/api-keys", level: 2 },
  { id: "api-keys-delete", label: "DELETE /admin/api-keys/:id", level: 2 },
  { id: "error-model", label: "Error Model", level: 1 },
]

export function ApiRefToc() {
  const [activeId, setActiveId] = React.useState<string>("")

  React.useEffect(() => {
    const ids = tocItems.map((item) => item.id)
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            setActiveId(entry.target.id)
            break
          }
        }
      },
      { rootMargin: "-80px 0px -60% 0px", threshold: 0 },
    )

    ids.forEach((id) => {
      const el = document.getElementById(id)
      if (el) observer.observe(el)
    })

    return () => observer.disconnect()
  }, [])

  return (
    <aside className="hidden w-52 shrink-0 xl:block xl:w-60">
      <div
        className="sticky top-14 overflow-y-auto border-l border-border/60 py-8 pl-6 pr-4"
        style={{ maxHeight: "calc(100vh - 3.5rem)" }}
      >
        <p className="mb-3 text-xs font-semibold uppercase tracking-widest text-muted-foreground">
          On this page
        </p>
        <nav>
          <ul className="space-y-0.5">
            {tocItems.map((item) => (
              <li key={item.id}>
                <Link
                  href={`#${item.id}`}
                  className={cn(
                    "block rounded py-1 text-xs transition-colors",
                    item.level === 1 ? "font-medium" : "pl-3",
                    activeId === item.id
                      ? "text-foreground"
                      : "text-muted-foreground hover:text-foreground",
                    item.level === 2 && "font-mono",
                  )}
                >
                  {item.label}
                </Link>
              </li>
            ))}
          </ul>
        </nav>
      </div>
    </aside>
  )
}
