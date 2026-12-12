"use client";

import Link from "next/link";
import { useState } from "react";
import { useAuth } from "@/lib/auth";
import { Mark } from "./Logo";

const LINKS = [
  { href: "/#film", label: "How it works" },
  { href: "/#people", label: "People" },
  { href: "/#retailers", label: "Retailers" },
  { href: "/#carriers", label: "Carriers" },
  { href: "/pricing", label: "Pricing" },
  { href: "/how-it-works", label: "Docs" },
];

export default function MarketingNav() {
  const [open, setOpen] = useState(false);
  const { user, loading } = useAuth();
  // Until the session is known, show neither link, so a signed-in visitor
  // never sees "Sign in" flash by.
  const account = loading ? null : user ? { href: "/dashboard", label: "Dashboard" } : { href: "/login", label: "Sign in" };
  return (
    <nav aria-label="Main" className="glass sticky top-2 z-40 rounded-2xl px-3 py-2">
      <div className="flex items-center gap-x-6 gap-y-2">
        <Link href="/" className="flex items-center gap-2.5 text-[17px] font-extrabold tracking-tight">
          <Mark />
          AddrPass
        </Link>
        <div className="hidden flex-1 items-center gap-x-5 text-[14.5px] font-semibold text-ink-2 lg:flex">
          {LINKS.map((l) => (
            <Link key={l.href} href={l.href} className="rounded-md py-2 hover:text-deep">
              {l.label}
            </Link>
          ))}
        </div>
        <span className="flex-1 lg:hidden" />
        {account && (
          <Link href={account.href} className="hidden px-2 py-2.5 text-[14.5px] font-semibold text-ink-2 hover:text-deep sm:block">
            {account.label}
          </Link>
        )}
        <Link href={user ? "/dashboard" : "/register"} className="btn !min-h-11 whitespace-nowrap !rounded-lg !text-sm">
          Create a pass
        </Link>
        <button
          type="button"
          className="flex h-11 w-11 items-center justify-center rounded-lg lg:hidden"
          aria-expanded={open}
          aria-controls="mk-menu"
          aria-label={open ? "Close menu" : "Open menu"}
          onClick={() => setOpen(!open)}
        >
          <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round">
            {open ? <path d="M6 6l12 12M18 6L6 18" /> : <path d="M4 7h16M4 12h16M4 17h16" />}
          </svg>
        </button>
      </div>
      {open && (
        <div id="mk-menu" className="mt-2 flex flex-col border-t border-white/70 pt-2 text-[15px] font-semibold lg:hidden">
          {[...LINKS, ...(account ? [account] : [])].map((l) => (
            <Link key={l.href} href={l.href} className="rounded-lg px-2 py-3" onClick={() => setOpen(false)}>
              {l.label}
            </Link>
          ))}
        </div>
      )}
    </nav>
  );
}
