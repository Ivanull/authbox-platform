"use client";

import React, { useState, useCallback, useEffect } from "react";
import { toast } from "sonner";
import {
  PlusIcon,
  CopyIcon,
  CheckIcon,
  TrashIcon,
  Loader2Icon,
  KeyRoundIcon,
  AlertTriangleIcon,
} from "lucide-react";

import { apiKeysApi, ApiClientError } from "@/lib/api";
import type { ApiKey, ApiKeyScope, CreateApiKeyResponse } from "@/lib/api";
import { useApi } from "@/hooks/use-api";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const SCOPES: { value: ApiKeyScope; label: string; description: string }[] = [
  {
    value: "verify",
    label: "Verify",
    description: "Send and check verification codes",
  },
  {
    value: "admin",
    label: "Admin",
    description: "Manage API keys, view audit logs and stats",
  },
];

function formatDate(dateStr: string): string {
  return new Date(dateStr).toLocaleDateString(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
}

function formatRelative(dateStr?: string): string {
  if (!dateStr) return "Never";
  const diff = Date.now() - new Date(dateStr).getTime();
  const mins = Math.floor(diff / 60_000);
  if (mins < 1) return "Just now";
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  return `${days}d ago`;
}

// ---------------------------------------------------------------------------
// Create dialog
// ---------------------------------------------------------------------------

function CreateApiKeyDialog({
  onCreated,
}: {
  onCreated: (result: CreateApiKeyResponse) => void;
}) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [scopes, setScopes] = useState<Set<ApiKeyScope>>(new Set(["verify"]));
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function toggleScope(scope: ApiKeyScope) {
    setScopes((prev) => {
      const next = new Set(prev);
      if (next.has(scope)) {
        next.delete(scope);
      } else {
        next.add(scope);
      }
      return next;
    });
  }

  async function handleCreate() {
    setError(null);
    if (!name.trim()) {
      setError("Name is required.");
      return;
    }
    if (scopes.size === 0) {
      setError("Select at least one scope.");
      return;
    }
    setIsSubmitting(true);
    try {
      const result = await apiKeysApi.create({
        name: name.trim(),
        scopes: Array.from(scopes),
      });
      toast.success("API key created successfully.");
      setOpen(false);
      setName("");
      setScopes(new Set(["verify"]));
      onCreated(result);
    } catch (err: unknown) {
      const message =
        err instanceof ApiClientError
          ? err.error.message
          : "Failed to create API key.";
      setError(message);
      toast.error(message);
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger render={<Button />}>
        <PlusIcon />
        Create API Key
      </DialogTrigger>

      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Create API Key</DialogTitle>
          <DialogDescription>
            Give this key a name and select the scopes it should have access to.
          </DialogDescription>
        </DialogHeader>

        <div className="flex flex-col gap-4">
          {error && (
            <div
              role="alert"
              className="rounded-lg bg-destructive/10 border border-destructive/20 px-3 py-2 text-sm text-destructive"
            >
              {error}
            </div>
          )}

          <div className="flex flex-col gap-1.5">
            <Label htmlFor="key-name">Key name</Label>
            <Input
              id="key-name"
              placeholder="e.g. Production backend"
              value={name}
              onChange={(e) => setName(e.target.value)}
              disabled={isSubmitting}
            />
          </div>

          <div className="flex flex-col gap-2">
            <Label>Scopes</Label>
            {SCOPES.map((scope) => (
              <div
                key={scope.value}
                className="flex items-start gap-3 rounded-lg border p-3"
              >
                <Switch
                  id={`scope-${scope.value}`}
                  checked={scopes.has(scope.value)}
                  onCheckedChange={() => toggleScope(scope.value)}
                  disabled={isSubmitting}
                />
                <div className="flex flex-col gap-0.5">
                  <Label
                    htmlFor={`scope-${scope.value}`}
                    className="cursor-pointer font-medium text-sm"
                  >
                    {scope.label}
                  </Label>
                  <p className="text-xs text-muted-foreground">
                    {scope.description}
                  </p>
                </div>
              </div>
            ))}
          </div>
        </div>

        <DialogFooter>
          <DialogClose render={<Button variant="outline" />}>Cancel</DialogClose>
          <Button onClick={handleCreate} disabled={isSubmitting}>
            {isSubmitting && <Loader2Icon className="size-4 animate-spin" />}
            Create key
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ---------------------------------------------------------------------------
// Secret reveal dialog
// ---------------------------------------------------------------------------

function SecretDialog({
  result,
  onClose,
}: {
  result: CreateApiKeyResponse | null;
  onClose: () => void;
}) {
  const [copied, setCopied] = useState(false);

  async function copySecret() {
    if (!result) return;
    try {
      await navigator.clipboard.writeText(result.secret);
      setCopied(true);
      toast.success("Secret copied to clipboard.");
      setTimeout(() => setCopied(false), 2500);
    } catch {
      toast.error("Failed to copy. Please copy manually.");
    }
  }

  return (
    <Dialog open={!!result} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>API Key Created</DialogTitle>
          <DialogDescription>
            Copy your secret now. It will not be shown again.
          </DialogDescription>
        </DialogHeader>

        <div className="flex flex-col gap-3">
          <div className="flex items-start gap-2 rounded-lg border border-yellow-400/40 bg-yellow-50 dark:bg-yellow-900/10 px-3 py-2.5 text-sm text-yellow-700 dark:text-yellow-400">
            <AlertTriangleIcon className="size-4 mt-0.5 shrink-0" />
            <span>
              This secret will only be shown once. Store it securely before closing this dialog.
            </span>
          </div>

          {result && (
            <>
              <div className="flex flex-col gap-1.5">
                <Label className="text-xs text-muted-foreground">Client ID</Label>
                <div className="rounded-lg bg-muted px-3 py-2 font-mono text-xs break-all select-all">
                  {result.apiKey.clientId}
                </div>
              </div>

              <div className="flex flex-col gap-1.5">
                <Label className="text-xs text-muted-foreground">Secret</Label>
                <div className="relative">
                  <div className="rounded-lg bg-muted px-3 py-2 pr-10 font-mono text-xs break-all select-all">
                    {result.secret}
                  </div>
                  <button
                    type="button"
                    onClick={copySecret}
                    aria-label="Copy secret"
                    className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground transition-colors"
                  >
                    {copied ? (
                      <CheckIcon className="size-4 text-green-600" />
                    ) : (
                      <CopyIcon className="size-4" />
                    )}
                  </button>
                </div>
              </div>
            </>
          )}
        </div>

        <DialogFooter>
          <Button onClick={onClose}>Done</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ---------------------------------------------------------------------------
// Revoke confirmation dialog
// ---------------------------------------------------------------------------

function RevokeDialog({
  apiKey,
  onRevoked,
  onClose,
}: {
  apiKey: ApiKey | null;
  onRevoked: () => void;
  onClose: () => void;
}) {
  const [isRevoking, setIsRevoking] = useState(false);

  async function handleRevoke() {
    if (!apiKey) return;
    setIsRevoking(true);
    try {
      await apiKeysApi.revoke(apiKey.id);
      toast.success(`"${apiKey.name}" has been revoked.`);
      onRevoked();
    } catch (err: unknown) {
      const message =
        err instanceof ApiClientError
          ? err.error.message
          : "Failed to revoke API key.";
      toast.error(message);
      onClose();
    } finally {
      setIsRevoking(false);
    }
  }

  return (
    <Dialog open={!!apiKey} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-sm">
        <DialogHeader>
          <DialogTitle>Revoke API Key</DialogTitle>
          <DialogDescription>
            Are you sure you want to revoke{" "}
            <strong className="text-foreground">{apiKey?.name}</strong>? This
            action cannot be undone and will immediately break any integrations
            using this key.
          </DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <DialogClose render={<Button variant="outline" />} disabled={isRevoking}>
            Cancel
          </DialogClose>
          <Button
            variant="destructive"
            onClick={handleRevoke}
            disabled={isRevoking}
          >
            {isRevoking && <Loader2Icon className="size-4 animate-spin" />}
            Revoke key
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ---------------------------------------------------------------------------
// Page
// ---------------------------------------------------------------------------

export default function ApiKeysPage() {
  const [newKeyResult, setNewKeyResult] = useState<CreateApiKeyResponse | null>(null);
  const [revokeTarget, setRevokeTarget] = useState<ApiKey | null>(null);

  const listKeys = useCallback(() => apiKeysApi.list(), []);
  const { data: keys, isLoading, execute: refetch } = useApi(listKeys);

  useEffect(() => {
    refetch().catch((err: unknown) => {
      if (err instanceof ApiClientError) {
        toast.error(err.error.message);
      }
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function handleCreated(result: CreateApiKeyResponse) {
    setNewKeyResult(result);
    refetch();
  }

  function handleRevoked() {
    setRevokeTarget(null);
    refetch();
  }

  const apiKeyList = keys ?? [];
  const activeCount = apiKeyList.filter((k) => k.status === "active").length;

  return (
    <div className="flex flex-col gap-6">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h1 className="font-heading text-2xl font-semibold">API Keys</h1>
          <p className="text-sm text-muted-foreground mt-0.5">
            Manage client credentials for your integrations
          </p>
        </div>
        <CreateApiKeyDialog onCreated={handleCreated} />
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Keys</CardTitle>
          <CardDescription>
            {isLoading
              ? "Loading…"
              : `${activeCount} active key${activeCount !== 1 ? "s" : ""}`}
          </CardDescription>
        </CardHeader>

        <CardContent>
          {isLoading ? (
            <div className="flex flex-col gap-2">
              {Array.from({ length: 4 }).map((_, i) => (
                <Skeleton key={i} className="h-10 w-full" />
              ))}
            </div>
          ) : apiKeyList.length === 0 ? (
            <div className="flex h-40 flex-col items-center justify-center gap-3 text-sm text-muted-foreground">
              <KeyRoundIcon className="size-8 opacity-40" />
              <p>No API keys yet. Create one to get started.</p>
            </div>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Name</TableHead>
                  <TableHead>Client ID</TableHead>
                  <TableHead>Scopes</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Last used</TableHead>
                  <TableHead>Created</TableHead>
                  <TableHead className="w-16" />
                </TableRow>
              </TableHeader>
              <TableBody>
                {apiKeyList.map((key) => {
                  const isRevoked = key.status === "revoked";
                  return (
                    <TableRow
                      key={key.id}
                      className={isRevoked ? "opacity-50" : undefined}
                    >
                      <TableCell>
                        <span
                          className={
                            isRevoked ? "line-through text-muted-foreground" : "font-medium"
                          }
                        >
                          {key.name}
                        </span>
                      </TableCell>
                      <TableCell className="font-mono text-xs text-muted-foreground">
                        {key.clientId.slice(0, 16)}…
                      </TableCell>
                      <TableCell>
                        <div className="flex flex-wrap gap-1">
                          {key.scopes.map((scope) => (
                            <Badge
                              key={scope}
                              variant="secondary"
                              className="text-xs"
                            >
                              {scope}
                            </Badge>
                          ))}
                        </div>
                      </TableCell>
                      <TableCell>
                        {isRevoked ? (
                          <Badge variant="outline" className="text-muted-foreground">
                            Revoked
                          </Badge>
                        ) : (
                          <Badge
                            variant="default"
                            className="bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-400"
                          >
                            Active
                          </Badge>
                        )}
                      </TableCell>
                      <TableCell className="text-xs text-muted-foreground">
                        {formatRelative(key.lastUsedAt)}
                      </TableCell>
                      <TableCell className="text-xs text-muted-foreground">
                        {formatDate(key.createdAt)}
                      </TableCell>
                      <TableCell>
                        {!isRevoked && (
                          <Button
                            variant="ghost"
                            size="icon-sm"
                            onClick={() => setRevokeTarget(key)}
                            aria-label={`Revoke ${key.name}`}
                            className="text-destructive hover:text-destructive"
                          >
                            <TrashIcon />
                          </Button>
                        )}
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      <SecretDialog
        result={newKeyResult}
        onClose={() => setNewKeyResult(null)}
      />

      <RevokeDialog
        apiKey={revokeTarget}
        onRevoked={handleRevoked}
        onClose={() => setRevokeTarget(null)}
      />
    </div>
  );
}
