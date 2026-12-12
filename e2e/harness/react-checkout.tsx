// The checkout page of the SDK's guide ("Frontend Usage (React)" in
// packages/sdk-js/README.md), written the way the guide shows it. The shop
// harness bundles this file and serves it at /checkout-react.
import { useState } from "react";
import { createRoot } from "react-dom/client";
import { AddrPassButton, AddrPassProvider } from "@addrpass/sdk/react";

declare global {
  interface Window {
    SHOP: { clientId: string; clientSecret: string; redirectUri: string; appURL: string; apiURL: string };
  }
}

function Checkout() {
  const [outcome, setOutcome] = useState("");
  return (
    <>
      <AddrPassButton onToken={(result) => setOutcome(`Address shared: ${result.share_token}`)} onError={(error) => setOutcome(`Could not share: ${error}`)} />
      <p role="status">{outcome}</p>
    </>
  );
}

const shop = window.SHOP;
createRoot(document.getElementById("root")!).render(
  <AddrPassProvider clientId={shop.clientId} clientSecret={shop.clientSecret} redirectUri={shop.redirectUri} scope="delivery" appURL={shop.appURL} apiURL={shop.apiURL}>
    <Checkout />
  </AddrPassProvider>,
);
