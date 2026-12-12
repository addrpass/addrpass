import { LANDING } from "@/lib/landing";
import Footer from "./Footer";
import MarketingNav from "./MarketingNav";

/** Shell for secondary marketing pages, in English: short sky, nav, content, footer. */
export default function MarketingPage({ children }: { children: React.ReactNode }) {
  return (
    <div className="mk-page">
      <div className="mk-wrap">
        <MarketingNav t={LANDING.en.nav} />
        {children}
        <Footer locale="en" t={LANDING.en} />
      </div>
    </div>
  );
}
