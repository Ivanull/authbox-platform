"use client";

import React, { useState, useEffect } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { toast } from "sonner";
import { CheckIcon, XIcon, Loader2Icon, EyeIcon, EyeOffIcon } from "lucide-react";

import { useAuth } from "@/lib/auth-context";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";

// Password requirement descriptor
interface PasswordRequirement {
  label: string;
  test: (pw: string) => boolean;
}

const PASSWORD_REQUIREMENTS: PasswordRequirement[] = [
  { label: "At least 12 characters", test: (pw) => pw.length >= 12 },
  { label: "Contains uppercase letter", test: (pw) => /[A-Z]/.test(pw) },
  { label: "Contains lowercase letter", test: (pw) => /[a-z]/.test(pw) },
  { label: "Contains a number", test: (pw) => /\d/.test(pw) },
  {
    label: "Contains special character",
    test: (pw) => /[!@#$%^&*()_+\-=[\]{};':"\\|,.<>/?]/.test(pw),
  },
];

function slugify(value: string): string {
  return value
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

export default function RegisterPage() {
  const router = useRouter();
  const { register } = useAuth();

  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [tenantName, setTenantName] = useState("");
  const [tenantSlug, setTenantSlug] = useState("");
  const [slugEdited, setSlugEdited] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Auto-generate slug from tenant name unless the user edited it manually
  useEffect(() => {
    if (!slugEdited && tenantName) {
      setTenantSlug(slugify(tenantName));
    }
  }, [tenantName, slugEdited]);

  const passedRequirements = PASSWORD_REQUIREMENTS.filter((r) =>
    r.test(password)
  );
  const allRequirementsMet =
    passedRequirements.length === PASSWORD_REQUIREMENTS.length;

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);

    if (!name.trim() || !email.trim() || !password || !tenantName.trim() || !tenantSlug.trim()) {
      setError("All fields are required.");
      return;
    }

    if (!allRequirementsMet) {
      setError("Password does not meet all requirements.");
      return;
    }

    setIsSubmitting(true);
    try {
      await register({
        name: name.trim(),
        email: email.trim(),
        password,
        tenantName: tenantName.trim(),
        tenantSlug: tenantSlug.trim(),
      });
      toast.success("Account created! Please sign in.");
      router.push("/login");
    } catch (err: unknown) {
      let message = "Registration failed. Please try again.";
      // ApiClientError carries { status, error: { code, message, details } }
      const apiErr = err as { error?: { message?: string; details?: Record<string, string[]> }; message?: string };
      if (apiErr.error?.details) {
        const fieldErrors = Object.entries(apiErr.error.details)
          .flatMap(([, msgs]) => msgs);
        message = fieldErrors.length > 0 ? fieldErrors.join(". ") : (apiErr.error.message ?? message);
      } else if (apiErr.error?.message) {
        message = apiErr.error.message;
      } else if (apiErr.message) {
        message = apiErr.message;
      }
      setError(message);
      toast.error(message);
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Create your account</CardTitle>
        <CardDescription>
          Set up your AuthBox workspace in under a minute.
        </CardDescription>
      </CardHeader>

      <form onSubmit={handleSubmit} noValidate>
        <CardContent className="flex flex-col gap-4">
          {error && (
            <div
              role="alert"
              className="rounded-lg bg-destructive/10 border border-destructive/20 px-3 py-2 text-sm text-destructive"
            >
              {error}
            </div>
          )}

          {/* Personal info */}
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="name">Full name</Label>
            <Input
              id="name"
              type="text"
              placeholder="Jane Smith"
              autoComplete="name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              disabled={isSubmitting}
              required
            />
          </div>

          <div className="flex flex-col gap-1.5">
            <Label htmlFor="email">Work email</Label>
            <Input
              id="email"
              type="email"
              placeholder="jane@example.com"
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              disabled={isSubmitting}
              required
            />
          </div>

          <div className="flex flex-col gap-1.5">
            <Label htmlFor="password">Password</Label>
            <div className="relative">
              <Input
                id="password"
                type={showPassword ? "text" : "password"}
                placeholder="Create a strong password"
                autoComplete="new-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                disabled={isSubmitting}
                required
                className="pr-9"
              />
              <button
                type="button"
                aria-label={showPassword ? "Hide password" : "Show password"}
                onClick={() => setShowPassword((v) => !v)}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground transition-colors"
                tabIndex={-1}
              >
                {showPassword ? (
                  <EyeOffIcon className="size-4" />
                ) : (
                  <EyeIcon className="size-4" />
                )}
              </button>
            </div>

            {password.length > 0 && (
              <ul className="mt-1 flex flex-col gap-1">
                {PASSWORD_REQUIREMENTS.map((req) => {
                  const passed = req.test(password);
                  return (
                    <li
                      key={req.label}
                      className={`flex items-center gap-1.5 text-xs ${
                        passed ? "text-green-600 dark:text-green-400" : "text-muted-foreground"
                      }`}
                    >
                      {passed ? (
                        <CheckIcon className="size-3 shrink-0" />
                      ) : (
                        <XIcon className="size-3 shrink-0" />
                      )}
                      {req.label}
                    </li>
                  );
                })}
              </ul>
            )}
          </div>

          {/* Workspace info */}
          <div className="border-t pt-4 flex flex-col gap-4">
            <p className="text-xs font-medium text-muted-foreground uppercase tracking-wide">
              Workspace
            </p>

            <div className="flex flex-col gap-1.5">
              <Label htmlFor="tenant-name">Workspace name</Label>
              <Input
                id="tenant-name"
                type="text"
                placeholder="Acme Corp"
                autoComplete="organization"
                value={tenantName}
                onChange={(e) => setTenantName(e.target.value)}
                disabled={isSubmitting}
                required
              />
            </div>

            <div className="flex flex-col gap-1.5">
              <Label htmlFor="tenant-slug">Workspace slug</Label>
              <Input
                id="tenant-slug"
                type="text"
                placeholder="acme-corp"
                autoComplete="off"
                autoCapitalize="none"
                value={tenantSlug}
                onChange={(e) => {
                  setSlugEdited(true);
                  setTenantSlug(e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, ""));
                }}
                disabled={isSubmitting}
                required
              />
              <p className="text-xs text-muted-foreground">
                Used for login and API identification. Only lowercase letters, numbers, and hyphens.
              </p>
            </div>
          </div>
        </CardContent>

        <CardFooter className="flex flex-col gap-3">
          <Button
            type="submit"
            className="w-full"
            size="lg"
            disabled={isSubmitting}
          >
            {isSubmitting && <Loader2Icon className="size-4 animate-spin" />}
            Create account
          </Button>
          <p className="text-center text-sm text-muted-foreground">
            Already have an account?{" "}
            <Link
              href="/login"
              className="text-primary underline underline-offset-4 hover:text-primary/80 transition-colors"
            >
              Sign in
            </Link>
          </p>
        </CardFooter>
      </form>
    </Card>
  );
}
