import type { InputHTMLAttributes } from "react";

export default function TextField({
  label,
  error,
  className = "",
  id,
  ...props
}: InputHTMLAttributes<HTMLInputElement> & {
  label: string;
  error?: string;
}) {
  const fieldId = id ?? `field-${label.toLowerCase().replace(/\s+/g, "-")}`;
  return (
    <label htmlFor={fieldId} className={`block ${className}`}>
      <span className="mb-2 block text-[13px] text-ink-muted">{label}</span>
      <input
        id={fieldId}
        aria-invalid={Boolean(error)}
        className={`surface-soft h-12 w-full rounded-[4px] px-4 text-[15px] text-ink placeholder:text-ink-muted/70 focus:outline-none ${
          error ? "border-crimson/60" : ""
        }`}
        {...props}
      />
      {error && <span className="mt-1.5 block text-[13px] text-crimson">{error}</span>}
    </label>
  );
}
