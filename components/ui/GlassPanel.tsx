import type { HTMLAttributes, ReactNode } from "react";

export default function GlassPanel({
  soft = false,
  className = "",
  children,
  ...props
}: HTMLAttributes<HTMLDivElement> & { soft?: boolean; children: ReactNode }) {
  return (
    <div
      className={`${soft ? "surface-soft" : "surface-panel"} rounded-[4px] ${className}`}
      {...props}
    >
      {children}
    </div>
  );
}

export function Chip({
  active = false,
  className = "",
  children,
  onClick,
}: {
  active?: boolean;
  className?: string;
  children: ReactNode;
  onClick?: () => void;
}) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={`inline-flex h-9 cursor-pointer items-center gap-2 rounded-[3px] px-4 text-[13px] tracking-wide transition duration-300 ${
        active
          ? "bg-ink text-ivory"
          : "border border-[#ded8d5] bg-white text-ink hover:border-ink"
      } ${className}`}
    >
      {children}
    </button>
  );
}
