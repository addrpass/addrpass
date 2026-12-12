import Footer from "./Footer";
import MarketingNav from "./MarketingNav";

/** Shell for secondary marketing pages: short sky, nav, content, footer. */
export default function MarketingPage({ children }: { children: React.ReactNode }) {
  return (
    <div className="mk-page">
      <div className="mk-wrap">
        <MarketingNav />
        {children}
        <Footer />
      </div>
    </div>
  );
}
