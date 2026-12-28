export default function Skeleton({ className = "" }: { className?: string }) {
  return (
    <div
      aria-hidden="true"
      className={`animate-shimmer rounded-2xl bg-gradient-to-br from-white/70 via-blush-100/80 to-lavender-100/70 ${className}`}
    />
  );
}

export function ProductCardSkeleton() {
  return (
    <div aria-hidden="true" className="space-y-3">
      <Skeleton className="aspect-[3/4] w-full" />
      <Skeleton className="h-4 w-2/3" />
      <Skeleton className="h-4 w-1/3" />
    </div>
  );
}
