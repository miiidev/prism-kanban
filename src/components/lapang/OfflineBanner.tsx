import { useEffect, useState } from "react";

export function OfflineBanner({ queuedCount }: { queuedCount: number }) {
  const [online, setOnline] = useState<boolean>(() =>
    typeof navigator === "undefined" ? true : navigator.onLine
  );

  useEffect(() => {
    const onOnline = () => setOnline(true);
    const onOffline = () => setOnline(false);
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    return () => {
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
    };
  }, []);

  if (online) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="shrink-0 w-full bg-[#FFF6CC] dark:bg-[#2F2712] border-b border-[#E6D27A] dark:border-[#5C4B1C] text-[#7A5A00] dark:text-[#F6D365] px-4 py-2 text-center text-[11px] font-semibold"
    >
      Offline · Changes save locally
      {queuedCount > 0
        ? ` · ${queuedCount} brief${queuedCount === 1 ? "" : "s"} queued`
        : ""}
    </div>
  );
}
