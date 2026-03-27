import type { Metadata } from "next"
import type React from "react"
import Link from "next/link"
import { Separator } from "@/components/ui/separator"
import { Button } from "@/components/ui/button"
import { PortalMobileNav } from "@/components/portal-mobile-nav"

export const metadata: Metadata = {
  title: {
    template: "%s | AuthBox Developers",
    default: "AuthBox Developer Portal",
  },
  description:
    "AuthBox developer documentation — multi-channel OTP, TOTP, and MFA APIs for your applications.",
}

const navLinks = [
  { href: "/docs", label: "Docs" },
  { href: "/docs/api-reference", label: "API Reference" },
  { href: "/docs/quickstart", label: "Quick Start" },
  { href: "/playground", label: "Playground" },
]

const docsSidebar = [
  {
    section: "Getting Started",
    links: [
      { href: "/docs/quickstart", label: "Quick Start" },
      { href: "/docs", label: "Overview" },
    ],
  },
  {
    section: "Verification",
    links: [
      { href: "/docs/api-reference#send-otp", label: "Send OTP" },
      { href: "/docs/api-reference#check-otp", label: "Check OTP" },
      { href: "/docs/api-reference#verification-status", label: "Verification Status" },
    ],
  },
  {
    section: "Security",
    links: [
      { href: "/docs/rate-limits", label: "Rate Limits" },
      { href: "/docs/api-reference#error-model", label: "Error Handling" },
    ],
  },
  {
    section: "Account",
    links: [
      { href: "/docs/api-reference#api-keys", label: "API Keys" },
      { href: "/docs/api-reference#admin", label: "Admin API" },
    ],
  },
]

export default function PortalLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-screen flex-col">
      {/* Top Navigation */}
      <header className="sticky top-0 z-50 w-full border-b border-border/60 bg-background/95 backdrop-blur supports-[backdrop-filter]:bg-background/80">
        <div className="mx-auto flex h-14 max-w-screen-xl items-center justify-between px-4 sm:px-6 lg:px-8">
          {/* Logo */}
          <Link href="/" className="flex items-center gap-2.5">
            <div className="flex size-7 items-center justify-center rounded-lg bg-foreground">
              <span className="text-xs font-bold text-background">AB</span>
            </div>
            <span className="font-semibold tracking-tight text-foreground">AuthBox</span>
          </Link>

          {/* Desktop nav */}
          <nav className="hidden items-center gap-1 md:flex">
            {navLinks.map((link) => (
              <Link
                key={link.href}
                href={link.href}
                className="rounded-md px-3 py-1.5 text-sm text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
              >
                {link.label}
              </Link>
            ))}
          </nav>

          {/* Right side */}
          <div className="flex items-center gap-2">
            <Button
              variant="ghost"
              size="sm"
              className="hidden md:inline-flex"
              render={<Link href="/login" />}
            >
              Sign In
            </Button>
            <Button size="sm" render={<Link href="/register" />}>
              Get Started
            </Button>
            {/* Mobile menu */}
            <PortalMobileNav links={navLinks} sidebarSections={docsSidebar} />
          </div>
        </div>
      </header>

      {/* Main content area */}
      <div className="flex flex-1">
        {/* Sidebar — only visible on docs pages on desktop */}
        <aside className="hidden w-56 shrink-0 border-r border-border/60 lg:block xl:w-64">
          <div className="sticky top-14 overflow-y-auto pb-10 pt-6" style={{ maxHeight: "calc(100vh - 3.5rem)" }}>
            <nav className="px-4 xl:px-6">
              {docsSidebar.map((section) => (
                <div key={section.section} className="mb-6">
                  <p className="mb-2 px-2 text-xs font-semibold uppercase tracking-widest text-muted-foreground">
                    {section.section}
                  </p>
                  <ul className="space-y-0.5">
                    {section.links.map((link) => (
                      <li key={link.href}>
                        <Link
                          href={link.href}
                          className="block rounded-md px-2 py-1.5 text-sm text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                        >
                          {link.label}
                        </Link>
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </nav>
          </div>
        </aside>

        {/* Page content */}
        <main className="min-w-0 flex-1">
          {children}
        </main>
      </div>

      {/* Footer */}
      <footer className="border-t border-border/60 bg-muted/30">
        <div className="mx-auto max-w-screen-xl px-4 py-10 sm:px-6 lg:px-8">
          <div className="grid grid-cols-2 gap-8 sm:grid-cols-4">
            <div className="col-span-2 sm:col-span-1">
              <div className="flex items-center gap-2">
                <div className="flex size-6 items-center justify-center rounded bg-foreground">
                  <span className="text-[10px] font-bold text-background">AB</span>
                </div>
                <span className="font-semibold text-foreground">AuthBox</span>
              </div>
              <p className="mt-2 text-xs text-muted-foreground leading-relaxed">
                Enterprise authentication platform for modern applications.
              </p>
            </div>
            <div>
              <p className="text-xs font-semibold uppercase tracking-widest text-muted-foreground">
                Product
              </p>
              <ul className="mt-3 space-y-2">
                {[
                  { href: "/", label: "Home" },
                  { href: "/register", label: "Sign Up" },
                  { href: "/login", label: "Sign In" },
                ].map((link) => (
                  <li key={link.href}>
                    <Link href={link.href} className="text-sm text-muted-foreground hover:text-foreground transition-colors">
                      {link.label}
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
            <div>
              <p className="text-xs font-semibold uppercase tracking-widest text-muted-foreground">
                Developers
              </p>
              <ul className="mt-3 space-y-2">
                {[
                  { href: "/docs", label: "Documentation" },
                  { href: "/docs/quickstart", label: "Quick Start" },
                  { href: "/docs/api-reference", label: "API Reference" },
                  { href: "/playground", label: "Playground" },
                ].map((link) => (
                  <li key={link.href}>
                    <Link href={link.href} className="text-sm text-muted-foreground hover:text-foreground transition-colors">
                      {link.label}
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
            <div>
              <p className="text-xs font-semibold uppercase tracking-widest text-muted-foreground">
                Security
              </p>
              <ul className="mt-3 space-y-2">
                {[
                  { href: "/docs/rate-limits", label: "Rate Limits" },
                  { href: "/docs/api-reference#error-model", label: "Error Handling" },
                ].map((link) => (
                  <li key={link.href}>
                    <Link href={link.href} className="text-sm text-muted-foreground hover:text-foreground transition-colors">
                      {link.label}
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          </div>
          <Separator className="my-8" />
          <div className="flex flex-col items-center justify-between gap-4 sm:flex-row">
            <p className="text-xs text-muted-foreground">
              &copy; {new Date().getFullYear()} AuthBox. All rights reserved.
            </p>
            <p className="text-xs text-muted-foreground">
              Built for developers. Secured by design.
            </p>
          </div>
        </div>
      </footer>
    </div>
  )
}
