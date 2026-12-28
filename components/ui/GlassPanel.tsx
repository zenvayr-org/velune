import type { HTMLAttributes, ReactNode } from "react";

export default function GlassPanel({
  soft = false,
  className = "",
  children,
  ...props
}: HTMLAttributes<HTMLDivElement> & { soft?: boolean; children: ReactNode }) {
  return (
    <div
      className={`${soft ? "glass-soft" : "glass-panel"} rounded-[1.4rem] ${className}`}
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
      className={`inline-flex h-9 cursor-pointer items-center gap-2 rounded-full px-4 text-[13px] tracking-wide transition duration-300 ${
        active
          ? "bg-ink text-ivory"
          : "glass-soft text-ink hover:bg-white/70"
      } ${className}`}
    >
      {children}
    </button>
  );
}
