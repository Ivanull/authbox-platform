"use client";

import { useEffect, useRef, useState } from "react";
import { cn } from "@/lib/utils";

interface TotpCodeProps {
  code: string;
  isExpiring: boolean;
  className?: string;
}

/**
 * Displays a TOTP code in large monospace font, split in the middle
 * with a brief scale animation whenever the code changes.
 */
export function TotpCode({ code, isExpiring, className }: TotpCodeProps) {
  const [animating, setAnimating] = useState(false);
  const prevCodeRef = useRef<string>(code);

  useEffect(() => {
    if (prevCodeRef.current !== code && prevCodeRef.current !== "") {
      setAnimating(true);
      const id = setTimeout(() => setAnimating(false), 300);
      prevCodeRef.current = code;
      return () => clearTimeout(id);
    }
    prevCodeRef.current = code;
  }, [code]);

  // Split the code into two halves for the "XXX XXX" display
  const mid = Math.ceil(code.length / 2);
  const firstHalf = code.slice(0, mid);
  const secondHalf = code.slice(mid);

  return (
    <span
      className={cn(
        "font-mono text-2xl font-bold tracking-widest tabular-nums transition-all duration-150",
        isExpiring ? "text-destructive" : "text-foreground",
        animating && "scale-110 opacity-70",
        className
      )}
      aria-label={`TOTP code: ${code.split("").join(" ")}`}
    >
      {firstHalf}
      <span className="mx-1.5 opacity-40">·</span>
      {secondHalf}
    </span>
  );
}
