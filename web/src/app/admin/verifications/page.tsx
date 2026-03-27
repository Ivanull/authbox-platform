"use client";

import React, {
  useState,
  useEffect,
  useCallback,
  useRef,
} from "react";
import { toast } from "sonner";
import {
  PlusIcon,
  CopyIcon,
  TrashIcon,
  ShieldCheckIcon,
  KeyRoundIcon,
  RefreshCwIcon,
  CheckIcon,
  Loader2Icon,
  AlertTriangleIcon,
} from "lucide-react";

import { totpApi, ApiClientError } from "@/lib/api";
import type { TotpAccount, TotpEnrollment, TotpCode } from "@/lib/api";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  CardDescription,
} from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
  DialogClose,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Separator } from "@/components/ui/separator";
import {
  Tabs,
  TabsList,
  TabsTrigger,
  TabsContent,
} from "@/components/ui/tabs";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { TotpCountdown } from "@/components/totp-countdown";
import { TotpCode as TotpCodeDisplay } from "@/components/totp-code";

// ---------------------------------------------------------------------------
// Color generation — deterministic HSL from issuer name
// ---------------------------------------------------------------------------

function issuerColor(issuer: string): string {
  let hash = 0;
  for (let i = 0; i < issuer.length; i++) {
    hash = issuer.charCodeAt(i) + ((hash << 5) - hash);
    hash |= 0;
  }
  const hue = Math.abs(hash) % 360;
  return `hsl(${hue}, 65%, 48%)`;
}

// ---------------------------------------------------------------------------
// AccountState — per-account live code + timer data
// ---------------------------------------------------------------------------

interface AccountState {
  code: string;
  expiresIn: number;
  period: number;
  loading: boolean;
  error: boolean;
}

// ---------------------------------------------------------------------------
// IssuerAvatar
// ---------------------------------------------------------------------------

function IssuerAvatar({ issuer }: { issuer: string }) {
  const color = issuerColor(issuer);
  const letter = issuer.trim().charAt(0).toUpperCase() || "?";

  return (
    <div
      className="flex size-11 shrink-0 items-center justify-center rounded-full text-base font-bold text-white shadow-sm"
      style={{ backgroundColor: color }}
      aria-hidden="true"
    >
      {letter}
    </div>
  );
}

// ---------------------------------------------------------------------------
// AccountCard — single TOTP account with live code
// ---------------------------------------------------------------------------

interface AccountCardProps {
  account: TotpAccount;
  state: AccountState;
  onDelete: () => void;
  onCopy: () => void;
}

function AccountCard({ account, state, onDelete, onCopy }: AccountCardProps) {
  const isExpiring = state.expiresIn <= 5;

  return (
    <Card className="group/account relative overflow-visible transition-shadow hover:shadow-md">
      <CardContent className="flex flex-col gap-3 py-4">
        {/* Header row: avatar + names + delete */}
        <div className="flex items-start gap-3">
          <IssuerAvatar issuer={account.issuer} />
          <div className="min-w-0 flex-1">
            <p className="truncate font-semibold leading-tight">{account.issuer}</p>
            <p className="truncate text-sm text-muted-foreground">{account.label}</p>
          </div>
          <Button
            variant="ghost"
            size="icon-sm"
            className="shrink-0 opacity-0 transition-opacity group-hover/account:opacity-100 text-muted-foreground hover:text-destructive"
            onClick={onDelete}
            aria-label={`Remove ${account.issuer}`}
          >
            <TrashIcon />
          </Button>
        </div>

        <Separator />

        {/* Code row */}
        <div className="flex items-center justify-between gap-2">
          {state.loading ? (
            <div className="flex items-center gap-2">
              <Skeleton className="h-7 w-28" />
            </div>
          ) : state.error ? (
            <span className="font-mono text-sm text-muted-foreground">
              — error —
            </span>
          ) : (
            <TotpCodeDisplay
              code={state.code}
              isExpiring={isExpiring}
            />
          )}

          <div className="flex items-center gap-2">
            {!state.loading && !state.error && (
              <TotpCountdown
                period={state.period}
                expiresIn={state.expiresIn}
              />
            )}
            <Button
              variant="outline"
              size="icon-sm"
              onClick={onCopy}
              disabled={state.loading || state.error}
              aria-label="Copy code"
            >
              <CopyIcon />
            </Button>
          </div>
        </div>
      </CardContent>
    </Card>
  );
}

// ---------------------------------------------------------------------------
// CopyableSecret — monospace box with copy button
// ---------------------------------------------------------------------------

function CopyableSecret({ value, label }: { value: string; label: string }) {
  const [copied, setCopied] = useState(false);

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      toast.error("Clipboard access denied");
    }
  }

  return (
    <div className="flex items-center gap-2 rounded-lg border bg-muted/50 px-3 py-2">
      <code className="flex-1 break-all font-mono text-xs">{value}</code>
      <Button
        variant="ghost"
        size="icon-xs"
        onClick={handleCopy}
        aria-label={`Copy ${label}`}
        className="shrink-0"
      >
        {copied ? <CheckIcon className="text-green-600" /> : <CopyIcon />}
      </Button>
    </div>
  );
}

// ---------------------------------------------------------------------------
// VerifyCodeInput — 6-digit code input with auto-submit
// ---------------------------------------------------------------------------

interface VerifyCodeInputProps {
  onSubmit: (code: string) => void;
  isLoading: boolean;
}

function VerifyCodeInput({ onSubmit, isLoading }: VerifyCodeInputProps) {
  const [value, setValue] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  function handleChange(e: React.ChangeEvent<HTMLInputElement>) {
    const digits = e.target.value.replace(/\D/g, "").slice(0, 6);
    setValue(digits);
    if (digits.length === 6) {
      onSubmit(digits);
    }
  }

  return (
    <div className="flex flex-col gap-2">
      <Label htmlFor="verify-code">6-digit verification code</Label>
      <Input
        id="verify-code"
        ref={inputRef}
        type="text"
        inputMode="numeric"
        pattern="\d{6}"
        autoComplete="one-time-code"
        placeholder="000000"
        value={value}
        onChange={handleChange}
        disabled={isLoading}
        className="font-mono tracking-widest text-center text-lg h-10"
        maxLength={6}
      />
      {isLoading && (
        <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
          <Loader2Icon className="size-3 animate-spin" />
          Verifying…
        </p>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// AddAccountDialog
// ---------------------------------------------------------------------------

interface AddAccountDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onAdded: () => void;
}

function AddAccountDialog({ open, onOpenChange, onAdded }: AddAccountDialogProps) {
  // Shared state
  const [tab, setTab] = useState<string>("create");

  // Create tab state
  const [createIssuer, setCreateIssuer] = useState("");
  const [createLabel, setCreateLabel] = useState("");
  const [enrollment, setEnrollment] = useState<TotpEnrollment | null>(null);
  const [isGenerating, setIsGenerating] = useState(false);
  const [isVerifying, setIsVerifying] = useState(false);
  const [verifyError, setVerifyError] = useState<string | null>(null);

  // Import tab state
  const [importIssuer, setImportIssuer] = useState("");
  const [importLabel, setImportLabel] = useState("");
  const [importSecret, setImportSecret] = useState("");
  const [importAlgorithm, setImportAlgorithm] = useState("SHA1");
  const [importDigits, setImportDigits] = useState("6");
  const [importPeriod, setImportPeriod] = useState("30");
  const [isImporting, setIsImporting] = useState(false);

  function resetAll() {
    setTab("create");
    setCreateIssuer("");
    setCreateLabel("");
    setEnrollment(null);
    setIsGenerating(false);
    setIsVerifying(false);
    setVerifyError(null);
    setImportIssuer("");
    setImportLabel("");
    setImportSecret("");
    setImportAlgorithm("SHA1");
    setImportDigits("6");
    setImportPeriod("30");
    setIsImporting(false);
  }

  function handleOpenChange(next: boolean) {
    if (!next) resetAll();
    onOpenChange(next);
  }

  // --- Create: generate enrollment ---
  async function handleGenerate() {
    if (!createIssuer.trim() || !createLabel.trim()) return;
    setIsGenerating(true);
    try {
      const result = await totpApi.enroll({
        issuer: createIssuer.trim(),
        label: createLabel.trim(),
      });
      setEnrollment(result);
    } catch (err) {
      const msg =
        err instanceof ApiClientError ? err.error.message : "Failed to generate";
      toast.error(msg);
    } finally {
      setIsGenerating(false);
    }
  }

  // --- Create: verify the newly enrolled account ---
  async function handleVerify(code: string) {
    if (!enrollment) return;
    setIsVerifying(true);
    setVerifyError(null);
    try {
      const result = await totpApi.verify(enrollment.id, code);
      if (result.valid) {
        toast.success(`${enrollment.issuer} added successfully`);
        onAdded();
        handleOpenChange(false);
      } else {
        setVerifyError("Incorrect code — try again");
        setIsVerifying(false);
      }
    } catch (err) {
      const msg =
        err instanceof ApiClientError ? err.error.message : "Verification failed";
      setVerifyError(msg);
      setIsVerifying(false);
    }
  }

  // --- Import ---
  async function handleImport() {
    if (!importIssuer.trim() || !importLabel.trim() || !importSecret.trim()) return;
    setIsImporting(true);
    try {
      await totpApi.import({
        issuer: importIssuer.trim(),
        label: importLabel.trim(),
        secret: importSecret.trim(),
        algorithm: importAlgorithm,
        digits: parseInt(importDigits, 10),
        period: parseInt(importPeriod, 10),
      });
      toast.success(`${importIssuer.trim()} imported successfully`);
      onAdded();
      handleOpenChange(false);
    } catch (err) {
      const msg =
        err instanceof ApiClientError ? err.error.message : "Import failed";
      toast.error(msg);
    } finally {
      setIsImporting(false);
    }
  }

  const canGenerate = createIssuer.trim().length > 0 && createLabel.trim().length > 0;
  const canImport =
    importIssuer.trim().length > 0 &&
    importLabel.trim().length > 0 &&
    importSecret.trim().length > 0;

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Add 2FA Account</DialogTitle>
          <DialogDescription>
            Generate a new TOTP secret or import an existing one.
          </DialogDescription>
        </DialogHeader>

        <Tabs value={tab} onValueChange={setTab}>
          <TabsList className="w-full">
            <TabsTrigger value="create" className="flex-1">
              Create New
            </TabsTrigger>
            <TabsTrigger value="import" className="flex-1">
              Import Existing
            </TabsTrigger>
          </TabsList>

          {/* ---------------------------------------------------------------- */}
          {/* Create New tab                                                    */}
          {/* ---------------------------------------------------------------- */}
          <TabsContent value="create" className="mt-4 flex flex-col gap-4">
            {!enrollment ? (
              <>
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="create-issuer">Service name</Label>
                  <Input
                    id="create-issuer"
                    placeholder="e.g. GitHub, AWS, Google"
                    value={createIssuer}
                    onChange={(e) => setCreateIssuer(e.target.value)}
                    disabled={isGenerating}
                  />
                </div>
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="create-label">Account</Label>
                  <Input
                    id="create-label"
                    placeholder="e.g. john@example.com"
                    value={createLabel}
                    onChange={(e) => setCreateLabel(e.target.value)}
                    disabled={isGenerating}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" && canGenerate) handleGenerate();
                    }}
                  />
                </div>

                <DialogFooter>
                  <DialogClose render={<Button variant="outline" />}>
                    Cancel
                  </DialogClose>
                  <Button
                    onClick={handleGenerate}
                    disabled={!canGenerate || isGenerating}
                  >
                    {isGenerating ? (
                      <>
                        <Loader2Icon className="animate-spin" />
                        Generating…
                      </>
                    ) : (
                      <>
                        <KeyRoundIcon />
                        Generate
                      </>
                    )}
                  </Button>
                </DialogFooter>
              </>
            ) : (
              // Enrollment result — show secret + verify step
              <>
                <div className="flex flex-col gap-1 rounded-lg border border-dashed bg-muted/30 p-3">
                  <div className="flex items-center gap-2 text-sm font-medium">
                    <ShieldCheckIcon className="size-4 text-primary" />
                    {enrollment.issuer}
                    <span className="text-muted-foreground">—</span>
                    <span className="text-muted-foreground">{enrollment.label}</span>
                  </div>
                </div>

                <div className="flex flex-col gap-1.5">
                  <Label className="text-xs text-muted-foreground uppercase tracking-wide">
                    Secret key
                  </Label>
                  <CopyableSecret value={enrollment.secret} label="secret key" />
                </div>

                <div className="flex flex-col gap-1.5">
                  <Label className="text-xs text-muted-foreground uppercase tracking-wide">
                    otpauth URI
                  </Label>
                  <CopyableSecret value={enrollment.otpauthUri} label="otpauth URI" />
                </div>

                <Separator />

                <div className="flex flex-col gap-3">
                  <p className="text-sm text-muted-foreground">
                    Add the account to your authenticator app, then enter the
                    generated code to confirm setup.
                  </p>
                  <VerifyCodeInput onSubmit={handleVerify} isLoading={isVerifying} />
                  {verifyError && (
                    <p className="flex items-center gap-1.5 text-xs text-destructive">
                      <AlertTriangleIcon className="size-3" />
                      {verifyError}
                    </p>
                  )}
                </div>

                <DialogFooter>
                  <Button
                    variant="outline"
                    onClick={() => setEnrollment(null)}
                    disabled={isVerifying}
                  >
                    Back
                  </Button>
                </DialogFooter>
              </>
            )}
          </TabsContent>

          {/* ---------------------------------------------------------------- */}
          {/* Import Existing tab                                               */}
          {/* ---------------------------------------------------------------- */}
          <TabsContent value="import" className="mt-4 flex flex-col gap-4">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="import-issuer">Service name</Label>
              <Input
                id="import-issuer"
                placeholder="e.g. GitHub"
                value={importIssuer}
                onChange={(e) => setImportIssuer(e.target.value)}
                disabled={isImporting}
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="import-label">Account</Label>
              <Input
                id="import-label"
                placeholder="e.g. john@example.com"
                value={importLabel}
                onChange={(e) => setImportLabel(e.target.value)}
                disabled={isImporting}
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="import-secret">Base32 secret</Label>
              <Input
                id="import-secret"
                placeholder="JBSWY3DPEHPK3PXP"
                value={importSecret}
                onChange={(e) => setImportSecret(e.target.value.toUpperCase())}
                disabled={isImporting}
                className="font-mono"
              />
            </div>

            <div className="grid grid-cols-3 gap-3">
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="import-algorithm" className="text-xs">
                  Algorithm
                </Label>
                <Select
                  value={importAlgorithm}
                  onValueChange={(v) => { if (v) setImportAlgorithm(v); }}
                >
                  <SelectTrigger id="import-algorithm" className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="SHA1">SHA1</SelectItem>
                    <SelectItem value="SHA256">SHA256</SelectItem>
                    <SelectItem value="SHA512">SHA512</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="import-digits" className="text-xs">
                  Digits
                </Label>
                <Select value={importDigits} onValueChange={(v) => { if (v) setImportDigits(v); }}>
                  <SelectTrigger id="import-digits" className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="6">6</SelectItem>
                    <SelectItem value="8">8</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="import-period" className="text-xs">
                  Period (s)
                </Label>
                <Select value={importPeriod} onValueChange={(v) => { if (v) setImportPeriod(v); }}>
                  <SelectTrigger id="import-period" className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="30">30</SelectItem>
                    <SelectItem value="60">60</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>

            <DialogFooter>
              <DialogClose render={<Button variant="outline" />}>
                Cancel
              </DialogClose>
              <Button
                onClick={handleImport}
                disabled={!canImport || isImporting}
              >
                {isImporting ? (
                  <>
                    <Loader2Icon className="animate-spin" />
                    Importing…
                  </>
                ) : (
                  <>
                    <PlusIcon />
                    Add Account
                  </>
                )}
              </Button>
            </DialogFooter>
          </TabsContent>
        </Tabs>
      </DialogContent>
    </Dialog>
  );
}

// ---------------------------------------------------------------------------
// DeleteConfirmDialog
// ---------------------------------------------------------------------------

interface DeleteConfirmDialogProps {
  account: TotpAccount | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onConfirm: () => void;
  isDeleting: boolean;
}

function DeleteConfirmDialog({
  account,
  open,
  onOpenChange,
  onConfirm,
  isDeleting,
}: DeleteConfirmDialogProps) {
  if (!account) return null;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-sm">
        <DialogHeader>
          <DialogTitle>Remove account?</DialogTitle>
          <DialogDescription>
            Are you sure you want to remove{" "}
            <strong className="text-foreground">{account.issuer}</strong> (
            {account.label})?
          </DialogDescription>
        </DialogHeader>

        <div className="flex items-start gap-2 rounded-lg border border-destructive/20 bg-destructive/5 p-3 text-sm text-destructive">
          <AlertTriangleIcon className="mt-0.5 size-4 shrink-0" />
          <p>
            This cannot be undone. Make sure you have a backup or an alternative
            2FA method before removing this account.
          </p>
        </div>

        <DialogFooter>
          <DialogClose render={<Button variant="outline" disabled={isDeleting} />}>
            Cancel
          </DialogClose>
          <Button
            variant="destructive"
            onClick={onConfirm}
            disabled={isDeleting}
          >
            {isDeleting ? (
              <>
                <Loader2Icon className="animate-spin" />
                Removing…
              </>
            ) : (
              <>
                <TrashIcon />
                Remove
              </>
            )}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ---------------------------------------------------------------------------
// Main page
// ---------------------------------------------------------------------------

export default function AuthenticatorPage() {
  const [accounts, setAccounts] = useState<TotpAccount[]>([]);
  const [isLoadingAccounts, setIsLoadingAccounts] = useState(true);
  const [accountStates, setAccountStates] = useState<
    Record<string, AccountState>
  >({});

  // Dialog state
  const [addOpen, setAddOpen] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<TotpAccount | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);

  // Clipboard feedback per account
  const [copiedIds, setCopiedIds] = useState<Set<string>>(new Set());

  // ---------------------------------------------------------------------------
  // Fetch account list
  // ---------------------------------------------------------------------------

  const fetchAccounts = useCallback(async () => {
    try {
      const data = await totpApi.list();
      setAccounts(data);
      return data;
    } catch (err) {
      const msg =
        err instanceof ApiClientError
          ? err.error.message
          : "Failed to load accounts";
      toast.error(msg);
      return [] as TotpAccount[];
    } finally {
      setIsLoadingAccounts(false);
    }
  }, []);

  // ---------------------------------------------------------------------------
  // Fetch code for a single account
  // ---------------------------------------------------------------------------

  const fetchCode = useCallback(async (account: TotpAccount) => {
    setAccountStates((prev) => ({
      ...prev,
      [account.id]: {
        ...(prev[account.id] ?? {
          code: "",
          expiresIn: account.period,
          period: account.period,
          error: false,
        }),
        loading: true,
        error: false,
      },
    }));
    try {
      const result = await totpApi.getCode(account.id);
      setAccountStates((prev) => ({
        ...prev,
        [account.id]: {
          code: result.code,
          expiresIn: result.expiresIn,
          period: result.period,
          loading: false,
          error: false,
        },
      }));
    } catch {
      setAccountStates((prev) => ({
        ...prev,
        [account.id]: {
          ...(prev[account.id] ?? {
            code: "",
            expiresIn: account.period,
            period: account.period,
          }),
          loading: false,
          error: true,
        },
      }));
    }
  }, []);

  // ---------------------------------------------------------------------------
  // Fetch all codes in parallel
  // ---------------------------------------------------------------------------

  const fetchAllCodes = useCallback(
    async (accs: TotpAccount[]) => {
      await Promise.allSettled(accs.map((a) => fetchCode(a)));
    },
    [fetchCode]
  );

  // ---------------------------------------------------------------------------
  // Initial load
  // ---------------------------------------------------------------------------

  useEffect(() => {
    fetchAccounts().then((accs) => {
      if (accs.length > 0) fetchAllCodes(accs);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ---------------------------------------------------------------------------
  // Auto-refresh: re-fetch codes when they expire
  // The interval ticks every second to keep timers in sync. When a code
  // expires (expiresIn hits 0) we fetch a fresh code immediately.
  // ---------------------------------------------------------------------------

  const accountStatesRef = useRef(accountStates);
  useEffect(() => {
    accountStatesRef.current = accountStates;
  }, [accountStates]);

  const accountsRef = useRef(accounts);
  useEffect(() => {
    accountsRef.current = accounts;
  }, [accounts]);

  useEffect(() => {
    if (accounts.length === 0) return;

    const id = setInterval(() => {
      const now = accountStatesRef.current;
      for (const account of accountsRef.current) {
        const state = now[account.id];
        // If the code has expired (expiresIn <= 0) and we're not already
        // loading a new one, fetch a fresh code.
        if (state && state.expiresIn <= 0 && !state.loading) {
          fetchCode(account);
        }
      }
    }, 1000);

    return () => clearInterval(id);
  }, [accounts, fetchCode]);

  // ---------------------------------------------------------------------------
  // Handlers
  // ---------------------------------------------------------------------------

  async function handleDelete() {
    if (!deleteTarget) return;
    setIsDeleting(true);
    try {
      await totpApi.delete(deleteTarget.id);
      toast.success(`${deleteTarget.issuer} removed`);
      setDeleteTarget(null);
      // Remove from local state immediately
      setAccounts((prev) => prev.filter((a) => a.id !== deleteTarget.id));
      setAccountStates((prev) => {
        const next = { ...prev };
        delete next[deleteTarget.id];
        return next;
      });
    } catch (err) {
      const msg =
        err instanceof ApiClientError ? err.error.message : "Failed to remove account";
      toast.error(msg);
    } finally {
      setIsDeleting(false);
    }
  }

  async function handleCopy(account: TotpAccount) {
    const state = accountStates[account.id];
    if (!state?.code) return;
    try {
      await navigator.clipboard.writeText(state.code);
      setCopiedIds((prev) => new Set(prev).add(account.id));
      setTimeout(() => {
        setCopiedIds((prev) => {
          const next = new Set(prev);
          next.delete(account.id);
          return next;
        });
      }, 2000);
      toast.success("Code copied to clipboard");
    } catch {
      toast.error("Clipboard access denied");
    }
  }

  function handleAdded() {
    fetchAccounts().then((accs) => {
      if (accs.length > 0) fetchAllCodes(accs);
    });
  }

  // ---------------------------------------------------------------------------
  // Render
  // ---------------------------------------------------------------------------

  return (
    <div className="flex flex-col gap-6">
      {/* Page header */}
      <div className="flex items-start justify-between gap-4">
        <div>
          <h1 className="font-heading text-2xl font-semibold">Authenticator</h1>
          <p className="mt-0.5 text-sm text-muted-foreground">
            Your 2FA accounts
          </p>
        </div>

        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            size="icon-sm"
            onClick={() =>
              fetchAccounts().then((accs) => {
                if (accs.length > 0) fetchAllCodes(accs);
              })
            }
            aria-label="Refresh accounts"
          >
            <RefreshCwIcon />
          </Button>
          <Button onClick={() => setAddOpen(true)}>
            <PlusIcon />
            Add Account
          </Button>
        </div>
      </div>

      {/* Account grid */}
      {isLoadingAccounts ? (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {Array.from({ length: 3 }).map((_, i) => (
            <Card key={i}>
              <CardContent className="flex flex-col gap-3 py-4">
                <div className="flex items-center gap-3">
                  <Skeleton className="size-11 rounded-full" />
                  <div className="flex flex-col gap-1.5 flex-1">
                    <Skeleton className="h-4 w-24" />
                    <Skeleton className="h-3 w-32" />
                  </div>
                </div>
                <Skeleton className="h-px w-full" />
                <Skeleton className="h-7 w-36" />
              </CardContent>
            </Card>
          ))}
        </div>
      ) : accounts.length === 0 ? (
        // Empty state
        <Card>
          <CardContent className="flex flex-col items-center gap-4 py-16 text-center">
            <div className="flex size-16 items-center justify-center rounded-full bg-muted">
              <ShieldCheckIcon className="size-8 text-muted-foreground" />
            </div>
            <div>
              <p className="font-medium">No accounts yet</p>
              <p className="mt-1 text-sm text-muted-foreground">
                Add your first 2FA account to get started.
              </p>
            </div>
            <Button onClick={() => setAddOpen(true)}>
              <PlusIcon />
              Add Account
            </Button>
          </CardContent>
        </Card>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {accounts.map((account) => {
            const state = accountStates[account.id] ?? {
              code: "",
              expiresIn: account.period,
              period: account.period,
              loading: true,
              error: false,
            };
            const isCopied = copiedIds.has(account.id);

            return (
              <div key={account.id} className="relative">
                <AccountCard
                  account={account}
                  state={state}
                  onDelete={() => setDeleteTarget(account)}
                  onCopy={() => (isCopied ? undefined : handleCopy(account))}
                />
                {isCopied && (
                  <div className="pointer-events-none absolute inset-0 flex items-center justify-center rounded-xl bg-background/60 backdrop-blur-[2px]">
                    <Badge className="gap-1.5 bg-green-600 text-white hover:bg-green-600">
                      <CheckIcon className="size-3" />
                      Copied
                    </Badge>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Account count footer */}
      {!isLoadingAccounts && accounts.length > 0 && (
        <p className="text-xs text-muted-foreground">
          {accounts.length} account{accounts.length !== 1 ? "s" : ""}
        </p>
      )}

      {/* Dialogs */}
      <AddAccountDialog
        open={addOpen}
        onOpenChange={setAddOpen}
        onAdded={handleAdded}
      />

      <DeleteConfirmDialog
        account={deleteTarget}
        open={deleteTarget !== null}
        onOpenChange={(open) => {
          if (!open) setDeleteTarget(null);
        }}
        onConfirm={handleDelete}
        isDeleting={isDeleting}
      />
    </div>
  );
}
