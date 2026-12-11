export default function Loading() {
  return (
    <div className="min-h-screen bg-[#fbf9f4] text-[#0d261e] animate-page-enter">
      {/* Header Placeholder */}
      <div className="sticky top-0 z-40 bg-[#fbf9f4]/95 border-b border-[#e6e2d8] h-16 px-4 sm:px-6 lg:px-8 flex items-center justify-between max-w-7xl mx-auto">
        <div className="h-7 w-32 rounded-xl bg-[#e6e2d8]/70 animate-pulse" />
        <div className="flex items-center gap-2.5">
          <div className="h-10 w-24 rounded-xl bg-[#064e3b]/15 animate-pulse" />
          <div className="size-10 rounded-xl bg-[#e6e2d8]/70 animate-pulse" />
        </div>
      </div>

      {/* Main Content Skeleton */}
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-6 space-y-6">
        <div className="h-32 sm:h-40 rounded-3xl bg-white border border-[#e6e2d8] p-6 animate-pulse" />
        <div className="flex gap-2.5 overflow-hidden">
          {[1, 2, 3, 4, 5].map((i) => (
            <div key={i} className="h-9 w-24 rounded-xl bg-white border border-[#e6e2d8] animate-pulse shrink-0" />
          ))}
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3 sm:gap-4">
          {[1, 2, 3, 4, 5, 6, 7, 8].map((i) => (
            <div
              key={i}
              className="bg-white rounded-2xl sm:rounded-3xl p-3 border border-[#e6e2d8] space-y-3 animate-pulse"
            >
              <div className="w-full aspect-4/3 rounded-xl bg-[#f3efe6]" />
              <div className="h-4 w-3/4 rounded bg-[#f3efe6]" />
              <div className="h-3 w-1/2 rounded bg-[#f3efe6]" />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
