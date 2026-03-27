"use client";

import React, { useState, useCallback, useEffect } from "react";
import { ChevronLeftIcon, ChevronRightIcon, ChevronDownIcon, ChevronRightIcon as ChevronRightSmIcon } from "lucide-react";
import { toast } from "sonner";

import { auditLogsApi, ApiClientError } from "@/lib/api";
import type { AuditLog } from "@/lib/api";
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
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

const PER_PAGE = 25;

const ACTION_TYPES = [
  "auth.login",
  "auth.logout",
  "auth.register",
  "api_key.create",
  "api_key.revoke",
  "verification.send",
  "verification.check",
  "tenant.update",
  "audit_log.list",
] as const;

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function formatTimestamp(dateStr: string): string {
  return new Date(dateStr).toLocaleString(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
}

function DiffView({ diff }: { diff: Record<string, { before: unknown; after: unknown }> }) {
  return (
    <div className="flex flex-col gap-2 mt-2 text-xs font-mono">
      {Object.entries(diff).map(([field, change]) => (
        <div key={field} className="flex flex-col gap-0.5">
          <span className="font-sans font-medium text-foreground">{field}</span>
          <div className="grid grid-cols-2 gap-2">
            <div className="rounded bg-red-50 dark:bg-red-900/20 px-2 py-1 text-red-700 dark:text-red-400 break-all">
              <span className="font-sans text-[10px] text-muted-foreground block mb-0.5">before</span>
              {JSON.stringify(change.before)}
            </div>
            <div className="rounded bg-green-50 dark:bg-green-900/20 px-2 py-1 text-green-700 dark:text-green-400 break-all">
              <span className="font-sans text-[10px] text-muted-foreground block mb-0.5">after</span>
              {JSON.stringify(change.after)}
            </div>
          </div>
        </div>
      ))}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Expandable row
// ---------------------------------------------------------------------------

function AuditLogRow({ log }: { log: AuditLog }) {
  const [expanded, setExpanded] = useState(false);
  const hasDiff = log.diff && Object.keys(log.diff).length > 0;

  return (
    <>
      <TableRow
        className={hasDiff ? "cursor-pointer" : undefined}
        onClick={hasDiff ? () => setExpanded((v) => !v) : undefined}
      >
        <TableCell>
          {hasDiff && (
            <span className="mr-1 inline-flex text-muted-foreground">
              {expanded ? (
                <ChevronDownIcon className="size-3.5" />
              ) : (
                <ChevronRightSmIcon className="size-3.5" />
              )}
            </span>
          )}
          <span className="text-xs text-muted-foreground">
            {formatTimestamp(log.timestamp)}
          </span>
        </TableCell>
        <TableCell>
          <span className="font-mono text-xs">{log.action}</span>
        </TableCell>
        <TableCell className="text-xs text-muted-foreground">
          {log.objectType}
          {log.objectId && (
            <span className="ml-1 font-mono opacity-60">
              {log.objectId.slice(0, 8)}…
            </span>
          )}
        </TableCell>
        <TableCell className="text-xs text-muted-foreground">
          {log.userEmail ?? log.userId ?? "—"}
        </TableCell>
        <TableCell className="font-mono text-xs text-muted-foreground">
          {log.ipAddress ?? "—"}
        </TableCell>
        <TableCell>
          {log.status === "success" ? (
            <Badge
              variant="default"
              className="bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-400 text-xs"
            >
              Success
            </Badge>
          ) : (
            <Badge variant="destructive" className="text-xs">
              Failed
            </Badge>
          )}
        </TableCell>
      </TableRow>
      {expanded && hasDiff && (
        <TableRow>
          <TableCell colSpan={6} className="bg-muted/30 px-4 py-3">
            <p className="text-xs font-medium text-muted-foreground mb-1">
              Changes
            </p>
            <DiffView diff={log.diff!} />
          </TableCell>
        </TableRow>
      )}
    </>
  );
}

// ---------------------------------------------------------------------------
// Page
// ---------------------------------------------------------------------------

export default function AuditLogsPage() {
  const [actionFilter, setActionFilter] = useState("ALL");
  const [userFilter, setUserFilter] = useState("");
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");
  const [cursor, setCursor] = useState<string | undefined>(undefined);
  const [cursorStack, setCursorStack] = useState<string[]>([]);

  const fetchLogs = useCallback(
    () =>
      auditLogsApi.list({
        action: actionFilter === "ALL" ? undefined : actionFilter,
        userId: userFilter.trim() || undefined,
        from: fromDate || undefined,
        to: toDate || undefined,
        cursor,
        perPage: PER_PAGE,
      }),
    [actionFilter, userFilter, fromDate, toDate, cursor]
  );

  const { data, isLoading, execute } = useApi(fetchLogs);

  useEffect(() => {
    execute().catch((err: unknown) => {
      if (err instanceof ApiClientError) {
        toast.error(err.error.message);
      }
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [actionFilter, userFilter, fromDate, toDate, cursor]);

  function resetFilters() {
    setActionFilter("ALL");
    setUserFilter("");
    setFromDate("");
    setToDate("");
    setCursor(undefined);
    setCursorStack([]);
  }

  function goNext() {
    const nextCursor = data?.pagination.nextCursor;
    if (!nextCursor) return;
    setCursorStack((prev) => [...prev, cursor ?? ""]);
    setCursor(nextCursor);
  }

  function goPrev() {
    if (cursorStack.length === 0) return;
    const newStack = [...cursorStack];
    const prev = newStack.pop();
    setCursorStack(newStack);
    setCursor(prev === "" ? undefined : prev);
  }

  const logs = data?.data ?? [];
  const hasNext = !!data?.pagination?.nextCursor;
  const hasPrev = cursorStack.length > 0;
  const total = data?.pagination?.total ?? 0;
  const page = cursorStack.length + 1;

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="font-heading text-2xl font-semibold">Audit Logs</h1>
        <p className="text-sm text-muted-foreground mt-0.5">
          Security and activity log for your workspace
        </p>
      </div>

      {/* Filters */}
      <Card>
        <CardHeader>
          <CardTitle className="text-sm">Filters</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="action-filter" className="text-xs">
                Action
              </Label>
              <Select
                value={actionFilter}
                onValueChange={(v) => {
                  setActionFilter(v ?? "ALL");
                  setCursor(undefined);
                  setCursorStack([]);
                }}
              >
                <SelectTrigger id="action-filter" className="h-8 text-sm w-full">
                  <SelectValue placeholder="All actions" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="ALL">All actions</SelectItem>
                  {ACTION_TYPES.map((action) => (
                    <SelectItem key={action} value={action}>
                      {action}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="flex flex-col gap-1.5">
              <Label htmlFor="user-filter" className="text-xs">
                User (email or ID)
              </Label>
              <Input
                id="user-filter"
                placeholder="Search by user…"
                value={userFilter}
                onChange={(e) => {
                  setUserFilter(e.target.value);
                  setCursor(undefined);
                  setCursorStack([]);
                }}
                className="h-8 text-sm"
              />
            </div>

            <div className="flex flex-col gap-1.5">
              <Label htmlFor="from-date" className="text-xs">
                From
              </Label>
              <Input
                id="from-date"
                type="date"
                value={fromDate}
                onChange={(e) => {
                  setFromDate(e.target.value);
                  setCursor(undefined);
                  setCursorStack([]);
                }}
                className="h-8 text-sm"
              />
            </div>

            <div className="flex flex-col gap-1.5">
              <Label htmlFor="to-date" className="text-xs">
                To
              </Label>
              <Input
                id="to-date"
                type="date"
                value={toDate}
                onChange={(e) => {
                  setToDate(e.target.value);
                  setCursor(undefined);
                  setCursorStack([]);
                }}
                className="h-8 text-sm"
              />
            </div>
          </div>

          <div className="mt-3 flex justify-end">
            <Button variant="outline" size="sm" onClick={resetFilters}>
              Clear filters
            </Button>
          </div>
        </CardContent>
      </Card>

      {/* Table */}
      <Card>
        <CardHeader>
          <CardTitle>Events</CardTitle>
          <CardDescription>
            {isLoading
              ? "Loading…"
              : `${total.toLocaleString()} event${total !== 1 ? "s" : ""} found`}
          </CardDescription>
        </CardHeader>
        <CardContent>
          {isLoading ? (
            <div className="flex flex-col gap-2">
              {Array.from({ length: 8 }).map((_, i) => (
                <Skeleton key={i} className="h-10 w-full" />
              ))}
            </div>
          ) : logs.length === 0 ? (
            <div className="flex h-40 items-center justify-center text-sm text-muted-foreground">
              No events match the current filters.
            </div>
          ) : (
            <>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Timestamp</TableHead>
                    <TableHead>Action</TableHead>
                    <TableHead>Object</TableHead>
                    <TableHead>User</TableHead>
                    <TableHead>IP Address</TableHead>
                    <TableHead>Status</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {logs.map((log) => (
                    <AuditLogRow key={log.id} log={log} />
                  ))}
                </TableBody>
              </Table>

              {/* Cursor-based pagination */}
              <div className="flex items-center justify-between pt-4">
                <p className="text-xs text-muted-foreground">
                  Page {page}{total > 0 ? ` · ${total.toLocaleString()} total` : ""}
                </p>
                <div className="flex items-center gap-1">
                  <Button
                    variant="outline"
                    size="icon-sm"
                    disabled={!hasPrev}
                    onClick={goPrev}
                    aria-label="Previous page"
                  >
                    <ChevronLeftIcon className="size-4" />
                  </Button>
                  <Button
                    variant="outline"
                    size="icon-sm"
                    disabled={!hasNext}
                    onClick={goNext}
                    aria-label="Next page"
                  >
                    <ChevronRightIcon className="size-4" />
                  </Button>
                </div>
              </div>
            </>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
