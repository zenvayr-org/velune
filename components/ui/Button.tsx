import type { ButtonHTMLAttributes, ReactNode } from "react";

type Variant = "primary" | "crimson" | "outline" | "ghost" | "glass";
type Size = "sm" | "md" | "lg";

const variants: Record<Variant, string> = {
  primary: "bg-ink text-ivory hover:bg-ink-soft",
  crimson: "bg-crimson text-ivory hover:bg-crimson-deep",
  outline:
    "border border-ink/25 text-ink hover:border-ink hover:bg-blush-100",
  ghost: "text-ink hover:bg-blush-100",
  glass: "border border-line bg-white text-ink hover:border-ink",
};

const sizes: Record<Size, string> = {
  sm: "h-9 px-4 text-[13px]",
  md: "h-11 px-6 text-sm",
  lg: "h-[52px] px-8 text-[15px]",
};

export default function Button({
  variant = "primary",
  size = "md",
  className = "",
  children,
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: Variant;
  size?: Size;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      className={`inline-flex cursor-pointer items-center justify-center gap-2 rounded-[3px] font-medium tracking-wide whitespace-nowrap transition duration-300 disabled:cursor-not-allowed disabled:opacity-45 ${variants[variant]} ${sizes[size]} ${className}`}
      {...props}
    >
      {children}
    </button>
  );
}
