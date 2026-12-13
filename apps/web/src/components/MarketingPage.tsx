import { LANDING } from "@/lib/landing";
import Footer from "./Footer";
import MarketingNav from "./MarketingNav";

/** Shell for secondary marketing pages, in English: nav, content, footer. */
export default function MarketingPage({ children }: { children: React.ReactNode }) {
  return (
    <div className="mk">
      <MarketingNav t={LANDING.en.nav} />
      <div className="mk-wrap pb-16 pt-6">{children}</div>
      <Footer locale="en" t={LANDING.en} />
    </div>
  );
}
