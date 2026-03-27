"use client";

import React from "react";

export default function AuthLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <div className="min-h-screen flex flex-col items-center justify-center bg-muted/30 px-4">
      <div className="mb-8 flex flex-col items-center gap-2">
        <div className="flex items-center justify-center size-10 rounded-lg bg-primary text-primary-foreground font-bold text-lg select-none">
          A
        </div>
        <span className="font-heading text-xl font-semibold tracking-tight">
          AuthBox
        </span>
        <p className="text-sm text-muted-foreground">
          Verification infrastructure for developers
        </p>
      </div>
      <div className="w-full max-w-sm">{children}</div>
    </div>
  );
}
