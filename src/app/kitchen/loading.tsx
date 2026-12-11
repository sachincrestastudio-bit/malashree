export default function KitchenLoading() {
  return (
    <div className="space-y-6 animate-page-enter">
      <div className="h-16 rounded-2xl bg-white border border-[#e6e2d8] animate-pulse" />
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        {[1, 2, 3].map((i) => (
          <div key={i} className="h-28 rounded-2xl bg-white border border-[#e6e2d8] animate-pulse" />
        ))}
      </div>
      <div className="h-72 rounded-3xl bg-white border border-[#e6e2d8] animate-pulse" />
    </div>
  );
}
