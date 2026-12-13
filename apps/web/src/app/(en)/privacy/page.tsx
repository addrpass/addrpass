import MarketingPage from "@/components/MarketingPage";

export const metadata = {
  title: "Privacy Policy",
  description: "How AddrPass handles your data.",
};

export default function PrivacyPage() {
  return (
    <MarketingPage>
      <main className="panel mx-auto w-full max-w-3xl px-6 py-10 sm:px-10">
        <p className="label mb-3 text-deep">Legal</p>
        <h1 className="h-display mb-3 text-4xl">Privacy Policy</h1>
        <p className="mb-10 text-sm text-fg-3">Last updated: December 13, 2026</p>

        <div className="prose-ap space-y-9 text-[15.5px] leading-relaxed text-fg-2">
          <section>
            <h2 className="text-ink">Who we are</h2>
            <p>
              AddrPass is operated by Omelas (&ldquo;we&rdquo;, &ldquo;us&rdquo;, &ldquo;our&rdquo;). Our infrastructure
              is hosted in Germany (EU). We are committed to protecting your privacy and handling your data transparently.
            </p>
          </section>

          <section>
            <h2 className="text-ink">What data we collect</h2>
            <ul>
              <li><strong>Account information:</strong> Email address and hashed password when you register.</li>
              <li><strong>Addresses:</strong> The addresses you choose to store in your vault. These are stored encrypted at rest.</li>
              <li><strong>Access logs:</strong> IP address, user agent, and timestamp when someone resolves one of your share links. This is shown to you in your dashboard so you can monitor access.</li>
              <li><strong>Usage data:</strong> Monthly resolution counts for billing purposes (paid plans only).</li>
            </ul>
          </section>

          <section>
            <h2 className="text-ink">What data we do NOT collect</h2>
            <ul>
              <li>We do not use cookies for tracking or advertising. The only cookie we set is <code>lang</code>: it remembers the language you pick from the language menu, for up to 400 days.</li>
              <li>We do not use analytics services (no Google Analytics, no trackers).</li>
              <li>We do not sell, rent, or share your personal data with third parties.</li>
              <li>We do not use your data for advertising or profiling.</li>
            </ul>
          </section>

          <section>
            <h2 className="text-ink">How we use your data</h2>
            <ul>
              <li><strong>Authentication:</strong> Your email and password are used to sign you in.</li>
              <li><strong>Address sharing:</strong> When you create a share link, the recipient can view the address fields you authorized. You control the scope, expiration, and access limits.</li>
              <li><strong>Access monitoring:</strong> Access logs are collected so you can see who accessed your address and when.</li>
              <li><strong>Billing:</strong> Resolution counts are tracked to enforce plan limits and calculate usage-based billing.</li>
            </ul>
          </section>

          <section>
            <h2 className="text-ink">Browser extension</h2>
            <p>The AddrPass browser extension:</p>
            <ul className="mt-2">
              <li>Stores your authentication token and cached addresses locally in your browser using <code>chrome.storage.local</code>.</li>
              <li>Communicates only with <code>api.addrpass.com</code> to authenticate, fetch addresses, and create share links.</li>
              <li>Detects address form fields on web pages using HTML attributes (autocomplete, name, id, placeholder). It does not read or transmit page content.</li>
              <li>Does not use remote code. All scripts are bundled locally in the extension package.</li>
              <li>Does not collect browsing history, analytics, or telemetry.</li>
            </ul>
          </section>

          <section>
            <h2 className="text-ink">Data storage and security</h2>
            <ul>
              <li>All data is stored on servers in Germany (EU).</li>
              <li>All connections use TLS encryption (HTTPS).</li>
              <li>Passwords are hashed with bcrypt before storage.</li>
              <li>Share tokens are generated using 144-bit CSPRNG and are not reversible.</li>
              <li>API keys are stored as bcrypt hashes; the plaintext is shown only once at creation.</li>
            </ul>
          </section>

          <section>
            <h2 className="text-ink">Your rights</h2>
            <p>Under GDPR and applicable data protection laws, you have the right to:</p>
            <ul className="mt-2">
              <li><strong>Access:</strong> View all data we hold about you (visible in your dashboard).</li>
              <li><strong>Rectification:</strong> Update your addresses and account information at any time.</li>
              <li><strong>Deletion:</strong> Delete your account and all associated data.</li>
              <li><strong>Portability:</strong> Export your data via the API.</li>
              <li><strong>Revocation:</strong> Revoke any share link instantly, cutting off access.</li>
            </ul>
          </section>

          <section>
            <h2 className="text-ink">Self-hosted instances</h2>
            <p>
              If you self-host AddrPass, your data never touches our servers. You are responsible for
              your own data storage, backups, and compliance. This privacy policy applies only to the
              cloud service at addrpass.com.
            </p>
          </section>

          <section>
            <h2 className="text-ink">Third-party services</h2>
            <ul>
              <li><strong>Cloudflare:</strong> DNS and static site hosting for addrpass.com. Cloudflare may process request metadata (IP, headers) per their privacy policy.</li>
              <li><strong>Scaleway:</strong> Sends our account emails (verification and password-reset codes) from servers in France. Scaleway processes your email address and the message for that purpose.</li>
              <li><strong>Stripe:</strong> Payment processing for paid plans. We do not store credit card information; Stripe handles this directly.</li>
            </ul>
          </section>

          <section>
            <h2 className="text-ink">Changes to this policy</h2>
            <p>
              We may update this policy from time to time. Changes will be posted on this page with an
              updated date. For significant changes, we will notify registered users by email.
            </p>
          </section>

          <section>
            <h2 className="text-ink">Contact</h2>
            <p>
              For privacy questions or data requests, open an issue on{" "}
              <a href="https://github.com/addrpass/addrpass/issues" target="_blank" rel="noopener noreferrer">
                GitHub
              </a>{" "}
              or email us at privacy@addrpass.com.
            </p>
          </section>
        </div>
      </main>
    </MarketingPage>
  );
}
