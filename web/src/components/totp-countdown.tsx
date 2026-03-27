"use client";

import { useState, useEffect, useRef } from "react";
import { cn } from "@/lib/utils";

interface TotpCountdownProps {
  period?: number;
  expiresIn: number;
  className?: string;
}

const SIZE = 36;
const STROKE = 3;
const RADIUS = (SIZE - STROKE) / 2;
const CIRCUMFERENCE = 2 * Math.PI * RADIUS;

export function TotpCountdown({
  period = 30,
  expiresIn,
  className,
}: TotpCountdownProps) {
  // Track seconds remaining with a ref for the interval, state for rendering
  const [secondsLeft, setSecondsLeft] = useState(() =>
    Math.max(0, Math.min(expiresIn, period))
  );
  const startTimeRef = useRef<number>(Date.now());
  const initialSecondsRef = useRef<number>(
    Math.max(0, Math.min(expiresIn, period))
  );

  // When expiresIn prop changes (new code fetched), reset the clock
  useEffect(() => {
    const clamped = Math.max(0, Math.min(expiresIn, period));
    initialSecondsRef.current = clamped;
    startTimeRef.current = Date.now();
    setSecondsLeft(clamped);
  }, [expiresIn, period]);

  useEffect(() => {
    const tick = () => {
      const elapsed = (Date.now() - startTimeRef.current) / 1000;
      const remaining = Math.max(
        0,
        Math.round(initialSecondsRef.current - elapsed)
      );
      setSecondsLeft(remaining);
    };

    const id = setInterval(tick, 500);
    return () => clearInterval(id);
  }, []);

  const isExpiring = secondsLeft <= 5;
  const progress = secondsLeft / period;
  const dashOffset = CIRCUMFERENCE * (1 - progress);

  return (
    <div
      className={cn("relative inline-flex items-center justify-center", className)}
      aria-label={`${secondsLeft} seconds remaining`}
    >
      <svg
        width={SIZE}
        height={SIZE}
        viewBox={`0 0 ${SIZE} ${SIZE}`}
        className="-rotate-90"
        aria-hidden="true"
      >
        {/* Background track */}
        <circle
          cx={SIZE / 2}
          cy={SIZE / 2}
          r={RADIUS}
          fill="none"
          strokeWidth={STROKE}
          className="stroke-muted"
        />
        {/* Progress ring */}
        <circle
          cx={SIZE / 2}
          cy={SIZE / 2}
          r={RADIUS}
          fill="none"
          strokeWidth={STROKE}
          strokeDasharray={CIRCUMFERENCE}
          strokeDashoffset={dashOffset}
          strokeLinecap="round"
          className={cn(
            "transition-[stroke-dashoffset] duration-500",
            isExpiring
              ? "stroke-destructive"
              : "stroke-primary"
          )}
        />
      </svg>
      <span
        className={cn(
          "absolute text-[10px] font-mono font-semibold leading-none tabular-nums",
          isExpiring ? "text-destructive" : "text-muted-foreground"
        )}
      >
        {secondsLeft}
      </span>
    </div>
  );
}
