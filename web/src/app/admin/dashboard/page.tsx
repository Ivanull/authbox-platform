"use client";

import React, { useEffect, useCallback } from "react";
import Link from "next/link";
import { toast } from "sonner";
import {
  TrendingUpIcon,
  ShieldCheckIcon,
  KeyRoundIcon,
  BuildingIcon,
  PlusIcon,
  BookOpenIcon,
  ArrowRightIcon,
} from "lucide-react";
import {
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
} from "recharts";

import { adminApi, ApiClientError } from "@/lib/api";
import type { DashboardStats, Verification } from "@/lib/api";
import { useApi } from "@/hooks/use-api";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Skeleton } from "@/components/ui/skeleton";
import {
  ChartContainer,
  ChartTooltip,
  ChartTooltipContent,
  type ChartConfig,
} from "@/components/ui/chart";

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const STATUS_STYLES: Record<
  string,
  { variant: "default" | "secondary" | "destructive" | "outline"; label: string; className?: string }
> = {
  PENDING: { variant: "outline", label: "Pending", className: "border-yellow-400 text-yellow-600 dark:text-yellow-400" },
  SENT: { variant: "secondary", label: "Sent", className: "bg-blue-100 text-blue-700 dark:bg-blue-900/30 dark:text-blue-400" },
  VERIFIED: { variant: "default", label: "Verified", className: "bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-400" },
  EXPIRED: { variant: "outline", label: "Expired", className: "text-muted-foreground" },
  FAILED: { variant: "destructive", label: "Failed" },
  LOCKED: { variant: "destructive", label: "Locked" },
};

function maskDestination(dest: string): string {
  if (dest.includes("@")) {
    const [local, domain] = dest.split("@");
    return `${local.slice(0, 2)}***@${domain}`;
  }
  // phone — keep last 4
  return `***${dest.slice(-4)}`;
}

function formatDate(dateStr: string): string {
  return new Date(dateStr).toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

// ---------------------------------------------------------------------------
// Stat card skeleton
// ---------------------------------------------------------------------------

function StatCardSkeleton() {
  return (
    <Card>
      <CardHeader className="pb-1">
        <Skeleton className="h-4 w-32" />
      </CardHeader>
      <CardContent>
        <Skeleton className="h-8 w-20 mb-1" />
        <Skeleton className="h-3 w-24" />
      </CardContent>
    </Card>
  );
}

// ---------------------------------------------------------------------------
// Chart config
// ---------------------------------------------------------------------------

const chartConfig: ChartConfig = {
  count: {
    label: "Total",
    color: "hsl(var(--chart-1))",
  },
  verified: {
    label: "Verified",
    color: "hsl(var(--chart-2))",
  },
};

// ---------------------------------------------------------------------------
// Page
// ---------------------------------------------------------------------------

export default function DashboardPage() {
  const getDashboard = useCallback(() => adminApi.getDashboard(), []);
  const { data, isLoading, execute } = useApi<DashboardStats, []>(getDashboard);

  useEffect(() => {
    execute().catch((err: unknown) => {
      if (err instanceof ApiClientError) {
        toast.error(err.error.message);
      }
    });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Derived stats for display (fallback to 0 while loading)
  const stats = {
    totalVerifications: 0,
    successRate: 0,
    activeApiKeys: 0,
    activeTenants: 0,
    verificationsByDay: [] as { date: string; count: number; verified: number }[],
    recentVerifications: [] as DashboardStats["recentVerifications"],
    ...data,
  };

  const statCards = [
    {
      title: "Total Verifications",
      value: stats.totalVerifications.toLocaleString(),
      description: "All time",
      icon: ShieldCheckIcon,
    },
    {
      title: "Success Rate",
      value: `${stats.successRate.toFixed(1)}%`,
      description: "Verified / sent",
      icon: TrendingUpIcon,
    },
    {
      title: "Active API Keys",
      value: stats.activeApiKeys.toLocaleString(),
      description: "Currently active",
      icon: KeyRoundIcon,
    },
    {
      title: "Active Tenants",
      value: stats.activeTenants.toLocaleString(),
      description: "Across platform",
      icon: BuildingIcon,
    },
  ];

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="font-heading text-2xl font-semibold">Dashboard</h1>
        <p className="text-sm text-muted-foreground mt-0.5">
          Overview of your AuthBox platform activity
        </p>
      </div>

      {/* Stat cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {isLoading
          ? Array.from({ length: 4 }).map((_, i) => <StatCardSkeleton key={i} />)
          : statCards.map((card) => (
              <Card key={card.title}>
                <CardHeader className="pb-1">
                  <div className="flex items-center justify-between">
                    <CardTitle className="text-sm font-medium text-muted-foreground">
                      {card.title}
                    </CardTitle>
                    <card.icon className="size-4 text-muted-foreground" />
                  </div>
                </CardHeader>
                <CardContent>
                  <p className="text-2xl font-bold">{card.value}</p>
                  <p className="text-xs text-muted-foreground mt-0.5">
                    {card.description}
                  </p>
                </CardContent>
              </Card>
            ))}
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        {/* Verifications chart */}
        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle>Verifications — Last 7 Days</CardTitle>
            <CardDescription>
              Total sent vs successfully verified
            </CardDescription>
          </CardHeader>
          <CardContent>
            {isLoading ? (
              <Skeleton className="h-[200px] w-full rounded-lg" />
            ) : stats.verificationsByDay.length === 0 ? (
              <div className="flex h-[200px] items-center justify-center text-sm text-muted-foreground">
                No data available
              </div>
            ) : (
              <ChartContainer config={chartConfig} className="h-[200px] w-full">
                <LineChart data={stats.verificationsByDay}>
                  <CartesianGrid strokeDasharray="3 3" className="stroke-muted" />
                  <XAxis
                    dataKey="date"
                    tick={{ fontSize: 11 }}
                    tickLine={false}
                    axisLine={false}
                    tickFormatter={(val: string) =>
                      new Date(val).toLocaleDateString(undefined, {
                        month: "short",
                        day: "numeric",
                      })
                    }
                  />
                  <YAxis
                    tick={{ fontSize: 11 }}
                    tickLine={false}
                    axisLine={false}
                    allowDecimals={false}
                  />
                  <ChartTooltip content={<ChartTooltipContent />} />
                  <Line
                    type="monotone"
                    dataKey="count"
                    stroke="var(--color-count)"
                    strokeWidth={2}
                    dot={false}
                  />
                  <Line
                    type="monotone"
                    dataKey="verified"
                    stroke="var(--color-verified)"
                    strokeWidth={2}
                    dot={false}
                  />
                </LineChart>
              </ChartContainer>
            )}
          </CardContent>
        </Card>

        {/* Quick actions */}
        <Card>
          <CardHeader>
            <CardTitle>Quick Actions</CardTitle>
            <CardDescription>Common tasks at a glance</CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-2">
            <Button
              variant="outline"
              className="w-full justify-start gap-2"
              render={<Link href="/admin/api-keys" />}
            >
              <PlusIcon className="size-4" />
              Create API Key
              <ArrowRightIcon className="ml-auto size-4 text-muted-foreground" />
            </Button>
            <Button
              variant="outline"
              className="w-full justify-start gap-2"
              render={
                <a
                  href="https://docs.authbox.dev"
                  target="_blank"
                  rel="noopener noreferrer"
                />
              }
            >
              <BookOpenIcon className="size-4" />
              View Docs
              <ArrowRightIcon className="ml-auto size-4 text-muted-foreground" />
            </Button>
            <Button
              variant="outline"
              className="w-full justify-start gap-2"
              render={<Link href="/admin/verifications" />}
            >
              <ShieldCheckIcon className="size-4" />
              All Verifications
              <ArrowRightIcon className="ml-auto size-4 text-muted-foreground" />
            </Button>
          </CardContent>
        </Card>
      </div>

      {/* Recent verifications table */}
      <Card>
        <CardHeader className="flex flex-row items-center justify-between">
          <div>
            <CardTitle>Recent Verifications</CardTitle>
            <CardDescription>Last 10 verification attempts</CardDescription>
          </div>
          <Button variant="outline" size="sm" render={<Link href="/admin/verifications" />}>
            View all
          </Button>
        </CardHeader>
        <CardContent>
          {isLoading ? (
            <div className="flex flex-col gap-2">
              {Array.from({ length: 5 }).map((_, i) => (
                <Skeleton key={i} className="h-10 w-full" />
              ))}
            </div>
          ) : stats.recentVerifications.length === 0 ? (
            <div className="flex h-32 items-center justify-center text-sm text-muted-foreground">
              No verifications yet
            </div>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>ID</TableHead>
                  <TableHead>Channel</TableHead>
                  <TableHead>Destination</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Created</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {stats.recentVerifications.map((v: Verification) => {
                  const statusStyle = STATUS_STYLES[v.status] ?? {
                    variant: "outline" as const,
                    label: v.status,
                  };
                  return (
                    <TableRow key={v.id}>
                      <TableCell className="font-mono text-xs text-muted-foreground">
                        {v.id.slice(0, 8)}…
                      </TableCell>
                      <TableCell>
                        <Badge variant="outline" className="text-xs">
                          {v.channel}
                        </Badge>
                      </TableCell>
                      <TableCell className="text-sm">
                        {maskDestination(v.destination)}
                      </TableCell>
                      <TableCell>
                        <Badge
                          variant={statusStyle.variant}
                          className={statusStyle.className}
                        >
                          {statusStyle.label}
                        </Badge>
                      </TableCell>
                      <TableCell className="text-xs text-muted-foreground">
                        {formatDate(v.createdAt)}
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
