import Link from "next/link";
export default function NotFound() {
  return <main className="mx-auto w-full max-w-[1600px] px-4 pt-40 pb-24 sm:px-6 lg:px-10">
    <p className="eyebrow text-ink-muted">404 · Lost on the runway</p>
    <h1 className="display-title mt-4 text-[40px] min-[390px]:text-[56px] sm:text-[80px]">This look <span className="display-italic">does not exist.</span></h1>
    <p className="mt-5 max-w-xl text-[15px] leading-relaxed text-ink-soft">The page you asked for is not in the collection. Return to the runway or browse the catalog.</p>
    <div className="mt-8 flex flex-wrap gap-3">
      <Link href="/" className="inline-flex h-11 items-center rounded-[3px] bg-ink px-6 text-sm font-medium text-ivory transition hover:bg-crimson">Home</Link>
      <Link href="/collections" className="surface-soft inline-flex h-11 items-center rounded-[3px] px-6 text-sm font-medium transition hover:bg-blush-100">Collections</Link>
    </div></main>;
}
