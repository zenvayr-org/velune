export default function Loading() {
  return <main className="mx-auto w-full max-w-[1600px] px-4 pt-40 pb-24 sm:px-6 lg:px-10" aria-busy="true" aria-label="Loading">
    <div className="glass-soft h-4 w-40 animate-pulse rounded-[3px]" />
    <div className="glass-soft mt-6 h-16 w-full max-w-2xl animate-pulse rounded-[4px]" />
    <div className="mt-10 grid grid-cols-2 gap-6 lg:grid-cols-4">{[0,1,2,3].map((i) => <div key={i} className="glass-soft aspect-[3/4] animate-pulse rounded-[4px]" />)}</div>
  </main>;
}
