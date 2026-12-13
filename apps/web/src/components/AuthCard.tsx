import { Mark } from "./Logo";
import { LanguageSelect } from "@/lib/i18n";

/** Centered card for sign-in, registration, consent and pass resolution. App surface: no landscape. */
export default function AuthCard({ children, wide = false }: { children: React.ReactNode; wide?: boolean }) {
  return (
    <div className="flex min-h-screen flex-col items-center gap-6 bg-bg px-4 py-10 sm:py-16">
      <a href="/" className="flex items-center gap-2.5 text-lg font-extrabold">
        <Mark size={28} />
        AddrPass
      </a>
      <main className={`panel w-full p-6 sm:p-8 ${wide ? "max-w-[520px]" : "max-w-[420px]"}`}>{children}</main>
      <LanguageSelect />
    </div>
  );
}

export function Spinner({ label }: { label: string }) {
  return (
    <p role="status" className="flex items-center justify-center gap-3 py-10 text-fg-2">
      <span aria-hidden="true" className="h-5 w-5 animate-spin rounded-full border-[3px] border-violet border-t-transparent" />
      {label}
    </p>
  );
}
