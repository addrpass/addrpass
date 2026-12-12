import Link from "next/link";
import { Mark } from "./Logo";

export default function Footer() {
  return (
    <footer className="flex flex-wrap items-center justify-between gap-x-10 gap-y-4 rounded-[28px] border border-white/10 bg-[#100e1c] px-6 py-7 text-sm text-[#c9c4d8] sm:px-10">
      <Link href="/" className="flex items-center gap-2.5 font-extrabold text-white">
        <Mark size={22} />
        AddrPass
      </Link>
      <nav aria-label="Footer" className="flex flex-wrap gap-x-6 gap-y-1 font-semibold">
        <Link href="/how-it-works" className="py-2 hover:text-white">Docs</Link>
        <Link href="/pricing" className="py-2 hover:text-white">Pricing</Link>
        <a href="https://github.com/addrpass/addrpass/blob/main/apps/api/openapi.yaml" className="py-2 hover:text-white">API</a>
        <a href="https://github.com/addrpass/addrpass" className="py-2 hover:text-white">GitHub</a>
        <Link href="/privacy" className="py-2 hover:text-white">Privacy</Link>
      </nav>
      <span>
        An <a href="https://omelas.tech" className="font-semibold text-white hover:underline">Omelas</a> product. AGPL-3.0.
      </span>
    </footer>
  );
}
