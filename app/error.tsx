"use client";
export default function ErrorPage({ reset }: { reset: () => void }) {
  return <main className="mx-auto w-full max-w-[1600px] px-4 pt-40 pb-24 sm:px-6 lg:px-10">
    <p className="eyebrow text-crimson">Something slipped</p>
    <h1 className="display-title mt-4 text-[40px] min-[390px]:text-[52px]">A seam <span className="display-italic">came loose.</span></h1>
    <p className="mt-4 max-w-xl text-sm leading-relaxed text-ink-soft">This demo page hit an error. Your bag and saved looks on this device are untouched.</p>
    <button type="button" onClick={reset} className="mt-8 inline-flex h-11 cursor-pointer items-center rounded-[3px] bg-ink px-6 text-sm font-medium text-ivory transition hover:bg-crimson">Try again</button>
  </main>;
}
