"use client";

import React, { useState, useCallback, useEffect } from "react";
import { toast } from "sonner";
import { Loader2Icon, BuildingIcon, UserIcon, CreditCardIcon, SaveIcon } from "lucide-react";

import { tenantApi, ApiClientError } from "@/lib/api";
import type { Tenant } from "@/lib/api";
import { useAuth } from "@/lib/auth-context";
import { useApi } from "@/hooks/use-api";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Separator } from "@/components/ui/separator";

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const PLAN_STYLES: Record<
  string,
  { label: string; variant: "default" | "secondary" | "outline" }
> = {
  free: { label: "Free", variant: "secondary" },
  starter: { label: "Starter", variant: "secondary" },
  pro: { label: "Pro", variant: "default" },
  enterprise: { label: "Enterprise", variant: "default" },
};

const STATUS_STYLES: Record<
  string,
  { label: string; className?: string }
> = {
  active: { label: "Active", className: "bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-400" },
  suspended: { label: "Suspended", className: "bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-400" },
  pending: { label: "Pending", className: "border-yellow-400 text-yellow-600 dark:text-yellow-400" },
};

function formatDate(dateStr: string): string {
  return new Date(dateStr).toLocaleDateString(undefined, {
    year: "numeric",
    month: "long",
    day: "numeric",
  });
}

// ---------------------------------------------------------------------------
// Tenant info card
// ---------------------------------------------------------------------------

function TenantInfoCard({ tenant, onNameSaved }: { tenant: Tenant; onNameSaved: (t: Tenant) => void }) {
  const [editName, setEditName] = useState(tenant.name);
  const [isSaving, setIsSaving] = useState(false);
  const [isDirty, setIsDirty] = useState(false);

  const planStyle = PLAN_STYLES[tenant.plan] ?? {
    label: tenant.plan,
    variant: "outline" as const,
  };
  const statusStyle = STATUS_STYLES[tenant.status] ?? {
    label: tenant.status,
  };

  function handleNameChange(val: string) {
    setEditName(val);
    setIsDirty(val.trim() !== tenant.name && val.trim().length > 0);
  }

  async function saveName() {
    if (!isDirty || !editName.trim()) return;
    setIsSaving(true);
    try {
      const updated = await tenantApi.update(tenant.id, { name: editName.trim() });
      toast.success("Workspace name updated.");
      setIsDirty(false);
      onNameSaved(updated);
    } catch (err: unknown) {
      const message =
        err instanceof ApiClientError
          ? err.error.message
          : "Failed to save changes.";
      toast.error(message);
    } finally {
      setIsSaving(false);
    }
  }

  return (
    <Card>
      <CardHeader>
        <div className="flex items-center gap-2">
          <BuildingIcon className="size-4 text-muted-foreground" />
          <CardTitle>Workspace</CardTitle>
        </div>
        <CardDescription>
          Your AuthBox workspace details and configuration
        </CardDescription>
      </CardHeader>

      <CardContent className="flex flex-col gap-4">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div className="flex flex-col gap-1.5">
            <Label className="text-xs text-muted-foreground">Plan</Label>
            <div>
              <Badge variant={planStyle.variant} className="capitalize">
                {planStyle.label}
              </Badge>
            </div>
          </div>

          <div className="flex flex-col gap-1.5">
            <Label className="text-xs text-muted-foreground">Status</Label>
            <div>
              <Badge
                variant="outline"
                className={statusStyle.className}
              >
                {statusStyle.label}
              </Badge>
            </div>
          </div>

          <div className="flex flex-col gap-1.5">
            <Label className="text-xs text-muted-foreground">Slug</Label>
            <code className="text-sm font-mono bg-muted rounded-md px-2 py-1 w-fit">
              {tenant.slug}
            </code>
          </div>

          <div className="flex flex-col gap-1.5">
            <Label className="text-xs text-muted-foreground">Created</Label>
            <p className="text-sm">{formatDate(tenant.createdAt)}</p>
          </div>
        </div>

        <Separator />

        <div className="flex flex-col gap-1.5">
          <Label htmlFor="workspace-name">Workspace name</Label>
          <div className="flex gap-2">
            <Input
              id="workspace-name"
              value={editName}
              onChange={(e) => handleNameChange(e.target.value)}
              placeholder="My Workspace"
              disabled={isSaving}
              className="max-w-xs"
            />
            <Button
              onClick={saveName}
              disabled={!isDirty || isSaving}
              size="default"
            >
              {isSaving ? (
                <Loader2Icon className="size-4 animate-spin" />
              ) : (
                <SaveIcon className="size-4" />
              )}
              Save
            </Button>
          </div>
        </div>
      </CardContent>
    </Card>
  );
}

// ---------------------------------------------------------------------------
// Plan card
// ---------------------------------------------------------------------------

function PlanCard({ tenant }: { tenant: Tenant }) {
  const planStyle = PLAN_STYLES[tenant.plan] ?? {
    label: tenant.plan,
    variant: "outline" as const,
  };

  const planFeatures: Record<string, string[]> = {
    free: [
      "100 verifications/month",
      "SMS & Email channels",
      "1 API key",
      "Community support",
    ],
    starter: [
      "10,000 verifications/month",
      "SMS & Email channels",
      "5 API keys",
      "Email support",
    ],
    pro: [
      "100,000 verifications/month",
      "SMS, Email & WhatsApp",
      "Unlimited API keys",
      "Priority support",
      "Webhook events",
    ],
    enterprise: [
      "Unlimited verifications",
      "All channels",
      "Unlimited API keys",
      "Dedicated support",
      "SLA guarantee",
      "Custom integrations",
    ],
  };

  const features = planFeatures[tenant.plan] ?? [];

  return (
    <Card>
      <CardHeader>
        <div className="flex items-center gap-2">
          <CreditCardIcon className="size-4 text-muted-foreground" />
          <CardTitle>Current Plan</CardTitle>
        </div>
        <CardDescription>Your subscription and usage limits</CardDescription>
      </CardHeader>

      <CardContent className="flex flex-col gap-4">
        <div className="flex items-center gap-3">
          <Badge variant={planStyle.variant} className="text-sm px-3 py-1 h-7 capitalize">
            {planStyle.label}
          </Badge>
        </div>

        {features.length > 0 && (
          <ul className="flex flex-col gap-1.5">
            {features.map((feature) => (
              <li key={feature} className="flex items-center gap-2 text-sm">
                <span className="size-1.5 rounded-full bg-primary shrink-0" />
                {feature}
              </li>
            ))}
          </ul>
        )}
      </CardContent>

      <CardFooter>
        <Button variant="outline" size="sm" disabled>
          Manage subscription
        </Button>
      </CardFooter>
    </Card>
  );
}

// ---------------------------------------------------------------------------
// Account card
// ---------------------------------------------------------------------------

function AccountCard() {
  const { user } = useAuth();

  return (
    <Card>
      <CardHeader>
        <div className="flex items-center gap-2">
          <UserIcon className="size-4 text-muted-foreground" />
          <CardTitle>Account</CardTitle>
        </div>
        <CardDescription>Your personal account details</CardDescription>
      </CardHeader>

      <CardContent>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div className="flex flex-col gap-1.5">
            <Label className="text-xs text-muted-foreground">Email</Label>
            <p className="text-sm">{user?.email ?? "—"}</p>
          </div>

          <div className="flex flex-col gap-1.5">
            <Label className="text-xs text-muted-foreground">Role</Label>
            <div>
              <Badge variant="secondary" className="capitalize">
                {user?.role ?? "member"}
              </Badge>
            </div>
          </div>

          <div className="flex flex-col gap-1.5">
            <Label className="text-xs text-muted-foreground">User ID</Label>
            <code className="text-xs font-mono text-muted-foreground break-all">
              {user?.userId ?? "—"}
            </code>
          </div>

          <div className="flex flex-col gap-1.5">
            <Label className="text-xs text-muted-foreground">Tenant ID</Label>
            <code className="text-xs font-mono text-muted-foreground break-all">
              {user?.tenantId ?? "—"}
            </code>
          </div>
        </div>
      </CardContent>
    </Card>
  );
}

// ---------------------------------------------------------------------------
// Page
// ---------------------------------------------------------------------------

export default function SettingsPage() {
  const { user } = useAuth();
  const tenantId = user?.tenantId ?? "";
  const fetchTenant = useCallback(() => tenantApi.getCurrent(tenantId), [tenantId]);
  const { data: tenant, isLoading, execute, setData } = useApi(fetchTenant);

  useEffect(() => {
    execute().catch((err: unknown) => {
      if (err instanceof ApiClientError) {
        toast.error(err.error.message);
      }
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function handleNameSaved(updated: Tenant) {
    setData(updated);
  }

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="font-heading text-2xl font-semibold">Settings</h1>
        <p className="text-sm text-muted-foreground mt-0.5">
          Manage your workspace and account preferences
        </p>
      </div>

      {isLoading ? (
        <div className="flex flex-col gap-4">
          <Skeleton className="h-56 w-full rounded-xl" />
          <Skeleton className="h-48 w-full rounded-xl" />
          <Skeleton className="h-40 w-full rounded-xl" />
        </div>
      ) : tenant ? (
        <>
          <TenantInfoCard tenant={tenant} onNameSaved={handleNameSaved} />
          <PlanCard tenant={tenant} />
          <AccountCard />
        </>
      ) : (
        <div className="flex h-40 items-center justify-center text-sm text-muted-foreground">
          Failed to load workspace settings.
        </div>
      )}
    </div>
  );
}
