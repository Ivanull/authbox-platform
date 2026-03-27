"use client";

import React, { useEffect } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  LayoutDashboardIcon,
  ShieldCheckIcon,
  KeyRoundIcon,
  ScrollTextIcon,
  SettingsIcon,
  LogOutIcon,
  ChevronUpIcon,
  MenuIcon,
} from "lucide-react";
import { toast } from "sonner";

import { useAuth } from "@/lib/auth-context";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarInset,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarProvider,
  SidebarTrigger,
} from "@/components/ui/sidebar";
import { Separator } from "@/components/ui/separator";

const NAV_ITEMS = [
  {
    label: "Dashboard",
    href: "/admin/dashboard",
    icon: LayoutDashboardIcon,
  },
  {
    label: "Verifications",
    href: "/admin/verifications",
    icon: ShieldCheckIcon,
  },
  {
    label: "API Keys",
    href: "/admin/api-keys",
    icon: KeyRoundIcon,
  },
  {
    label: "Audit Logs",
    href: "/admin/audit-logs",
    icon: ScrollTextIcon,
  },
  {
    label: "Settings",
    href: "/admin/settings",
    icon: SettingsIcon,
  },
] as const;

function getInitials(name: string): string {
  return name
    .split(" ")
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? "")
    .join("");
}

export default function AdminLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const { isAuthenticated, isLoading, user, logout } = useAuth();
  const router = useRouter();
  const pathname = usePathname();

  useEffect(() => {
    if (!isLoading && !isAuthenticated) {
      router.replace("/login");
    }
  }, [isLoading, isAuthenticated, router]);

  async function handleLogout() {
    try {
      await logout();
      router.replace("/login");
    } catch {
      toast.error("Logout failed. Please try again.");
    }
  }

  // Show a minimal loading shell while auth is being rehydrated
  if (isLoading) {
    return (
      <div className="flex h-screen items-center justify-center">
        <div className="flex flex-col items-center gap-3">
          <div className="flex items-center justify-center size-10 rounded-lg bg-primary text-primary-foreground font-bold text-lg">
            A
          </div>
          <Skeleton className="h-2 w-24" />
        </div>
      </div>
    );
  }

  // Not authenticated — useEffect will redirect, render nothing
  if (!isAuthenticated) {
    return null;
  }

  const userInitials = getInitials(user?.email ?? "U");
  const displayName = user?.email ?? "User";

  return (
    <SidebarProvider>
      <Sidebar collapsible="offcanvas">
        {/* Header */}
        <SidebarHeader>
          <SidebarMenu>
            <SidebarMenuItem>
              <SidebarMenuButton
                size="lg"
                render={<Link href="/admin/dashboard" />}
                className="gap-3"
              >
                <div className="flex items-center justify-center size-7 rounded-md bg-primary text-primary-foreground font-bold text-sm shrink-0">
                  A
                </div>
                <div className="flex flex-col leading-tight">
                  <span className="font-semibold text-sm">AuthBox</span>
                  {user?.tenantName && (
                    <span className="text-xs text-muted-foreground truncate max-w-[120px]">
                      {user.tenantName}
                    </span>
                  )}
                </div>
              </SidebarMenuButton>
            </SidebarMenuItem>
          </SidebarMenu>
        </SidebarHeader>

        {/* Navigation */}
        <SidebarContent>
          <SidebarGroup>
            <SidebarGroupLabel>Navigation</SidebarGroupLabel>
            <SidebarGroupContent>
              <SidebarMenu>
                {NAV_ITEMS.map((item) => {
                  const isActive =
                    pathname === item.href ||
                    (item.href !== "/admin/dashboard" &&
                      pathname.startsWith(item.href));
                  return (
                    <SidebarMenuItem key={item.href}>
                      <SidebarMenuButton
                        render={<Link href={item.href} />}
                        isActive={isActive}
                        tooltip={item.label}
                      >
                        <item.icon />
                        <span>{item.label}</span>
                      </SidebarMenuButton>
                    </SidebarMenuItem>
                  );
                })}
              </SidebarMenu>
            </SidebarGroupContent>
          </SidebarGroup>
        </SidebarContent>

        {/* Footer with user menu */}
        <SidebarFooter>
          <SidebarMenu>
            <SidebarMenuItem>
              <DropdownMenu>
                <DropdownMenuTrigger
                  render={
                    <SidebarMenuButton
                      size="lg"
                      className="data-open:bg-sidebar-accent data-open:text-sidebar-accent-foreground"
                    />
                  }
                >
                  <Avatar size="sm">
                    <AvatarFallback>{userInitials}</AvatarFallback>
                  </Avatar>
                  <div className="flex flex-col leading-tight flex-1 min-w-0">
                    <span className="text-sm font-medium truncate">
                      {displayName}
                    </span>
                    <span className="text-xs text-muted-foreground capitalize">
                      {user?.role ?? "member"}
                    </span>
                  </div>
                  <ChevronUpIcon className="ml-auto size-4 shrink-0" />
                </DropdownMenuTrigger>
                <DropdownMenuContent side="top" className="w-56">
                  <DropdownMenuItem
                    render={<Link href="/admin/settings" />}
                  >
                    <SettingsIcon />
                    Settings
                  </DropdownMenuItem>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem
                    variant="destructive"
                    onClick={handleLogout}
                  >
                    <LogOutIcon />
                    Sign out
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </SidebarMenuItem>
          </SidebarMenu>
        </SidebarFooter>
      </Sidebar>

      <SidebarInset>
        {/* Top bar */}
        <header className="flex h-12 shrink-0 items-center gap-2 border-b px-4">
          <SidebarTrigger className="-ml-1 md:hidden">
            <MenuIcon />
          </SidebarTrigger>
          <Separator orientation="vertical" className="h-4 md:hidden" />
          <nav aria-label="breadcrumb" className="hidden sm:flex items-center gap-1 text-sm text-muted-foreground">
            <span>AuthBox</span>
            <span>/</span>
            <span className="text-foreground font-medium">
              {NAV_ITEMS.find(
                (item) =>
                  pathname === item.href ||
                  (item.href !== "/admin/dashboard" &&
                    pathname.startsWith(item.href))
              )?.label ?? "Admin"}
            </span>
          </nav>
        </header>

        {/* Page content */}
        <main className="flex-1 overflow-auto p-4 sm:p-6">{children}</main>
      </SidebarInset>
    </SidebarProvider>
  );
}
