import { cn } from '@/lib/utils';

interface LoadingSpinnerProps {
  /** Visual size of the spinner. Defaults to "md". */
  size?: 'sm' | 'md' | 'lg';
  /** Additional Tailwind classes applied to the wrapper element. */
  className?: string;
  /** Accessible label announced to screen readers. Defaults to "Loading". */
  label?: string;
}

const sizeClasses = {
  sm: 'size-4 border-2',
  md: 'size-8 border-2',
  lg: 'size-12 border-[3px]',
} as const;

export function LoadingSpinner({
  size = 'md',
  className,
  label = 'Loading',
}: LoadingSpinnerProps) {
  return (
    <div
      role="status"
      aria-label={label}
      className={cn('flex items-center justify-center', className)}
    >
      <span
        className={cn(
          'animate-spin rounded-full border-current border-t-transparent text-primary',
          sizeClasses[size],
        )}
      />
      <span className="sr-only">{label}</span>
    </div>
  );
}

/** Full-viewport centred overlay — useful for page-level loading states. */
export function LoadingScreen({ label = 'Loading' }: { label?: string }) {
  return (
    <div className="flex h-full min-h-screen flex-1 items-center justify-center">
      <LoadingSpinner size="lg" label={label} />
    </div>
  );
}
