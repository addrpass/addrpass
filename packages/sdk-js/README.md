# @addrpass/sdk

Official JavaScript/TypeScript SDK for [AddrPass](https://addrpass.com) — tokenized address sharing with access control, monitoring, and revocation.

## Install

```bash
npm install @addrpass/sdk
```

## Backend Usage (Node.js / Server)

### Resolve a shared address token

```typescript
import { AddrPassClient } from "@addrpass/sdk";

const client = new AddrPassClient();

// Resolve a public share token — no auth needed
const { address, scope } = await client.resolve("faM9_4ZyBEdv-RKInfgLdk3K");
console.log(address.line1, address.city, address.country);

// PIN-protected share: the PIN is sent in the X-AddrPass-Pin header, never in the URL
const protectedShare = await client.resolve("faM9_4ZyBEdv-RKInfgLdk3K", { pin: "4821" });
```

Shares created with `access_type: "authenticated"` (including every share created by the
OAuth consent flow) only resolve for a business that holds a grant on them, so resolve them
with a client that has business credentials.

### Authenticate with API keys

```typescript
import { AddrPassClient } from "@addrpass/sdk";

const client = new AddrPassClient({
  clientId: "ap_your_client_id",
  clientSecret: "aps_your_client_secret",
});

// Client auto-authenticates on first request
const { address } = await client.resolve("token_here");
```

### OAuth2 Authorization Code Flow (E-commerce)

```typescript
import { AddrPassClient } from "@addrpass/sdk";

const client = new AddrPassClient({
  clientId: "ap_your_client_id",
  clientSecret: "aps_your_client_secret",
});

// Step 1: Generate authorization URL for the customer
const authURL = client.getAuthorizationURL({
  redirectUri: "https://yourshop.com/callback",
  scope: "delivery",
  state: "order_12345",
});
// Redirect customer to authURL

// Step 2: Exchange the code (in your callback handler)
const { access_token, share_token, scope } = await client.exchangeCode(
  code,
  "https://yourshop.com/callback"
);

// Step 3: Resolve the address. exchangeCode() kept the access token on the client;
// the share token alone resolves for nobody else.
const { address } = await client.resolve(share_token);
// Ship to: address.line1, address.city, ...
```

### Delivery flow: retailer → carrier → courier

The retailer stores only the token. The carrier reads only the zone and prints a label.
The courier sees the delivery address only for that delivery, only inside the delivery
window. On delivery the token expires.

```typescript
// Retailer (business credentials): hand the parcel to a carrier.
// `scope` is what the carrier gets from resolve(); `scan_scope` is what its
// couriers get from scanLabel() inside the delivery window.
await retailer.createDelegation({
  share_token,
  to_business_id: "carrier-business-uuid",
  scope: "zone",
  scan_scope: "delivery",
  note: "Order #1234",
});

// Carrier (business credentials): routing sees the zone, nothing else.
const { address } = await carrier.resolve(share_token);
console.log(address.city, address.post_code); // no street, no name, no phone

// Carrier prints a label and sets the delivery window (max 72 hours).
const { label } = await carrier.createLabel({
  share_token,
  window_start: new Date("2026-03-01T08:00:00Z"),
  window_end: new Date("2026-03-01T18:00:00Z"),
});
console.log(label.reference_code); // "AP-7X3K-9M2P"  (the QR code encodes only this)
console.log(label.zone_code);      // "DE-BER-101"
const imageURL = carrier.labelImageURL(label.reference_code);

// Reschedule if needed
await carrier.setLabelWindow(label.reference_code, {
  window_start: "2026-03-02T08:00:00Z",
  window_end: "2026-03-02T18:00:00Z",
});

// Courier app: scan the code. Outside the window this rejects with status 403.
const scan = await carrier.scanLabel(label.reference_code, "courier-17");
console.log(scan.address.recipient, scan.address.line1); // delivery scope: no phone

// Handed over: the share expires. The retailer's token, the carrier's
// delegation and any further scan stop resolving (status 410).
await carrier.markDelivered(label.reference_code, "courier-17");
```

Every scan, allowed or refused, shows up in the owner's access log
(`getAccessLogs(shareId)`) with the business, the courier id and the outcome.

### Manage delegations (share owner)

```typescript
// Delegate a share to a business
const delegation = await client.createDelegation({
  share_id: share.id,
  to_business_id: "retailer-business-uuid",
  scope: "delivery",
  scan_scope: "delivery", // lets the retailer pass scanning on to a carrier
  note: "Package #1234",
});

// Revoke at any time
await client.revokeDelegation(delegation.id);
```

## Frontend Usage (React)

### Setup provider

```tsx
import { AddrPassProvider, AddrPassButton } from "@addrpass/sdk/react";

function App() {
  return (
    <AddrPassProvider
      clientId="ap_your_client_id"
      clientSecret="aps_your_client_secret"  // For server-side exchange
      redirectUri="https://yourshop.com/callback"
      scope="delivery"
    >
      <Checkout />
    </AddrPassProvider>
  );
}
```

### Checkout button

```tsx
import { AddrPassButton } from "@addrpass/sdk/react";

function Checkout() {
  return (
    <AddrPassButton
      onToken={(result) => {
        console.log("Share token:", result.share_token);
        // Send to your backend to resolve the address
      }}
      onError={(error) => console.error(error)}
    />
  );
}
```

### Custom UI with hook

```tsx
import { useAddrPass } from "@addrpass/sdk/react";

function CustomCheckout() {
  const { authorize, result, loading, error } = useAddrPass();

  if (result) {
    return <p>Address shared! Token: {result.share_token}</p>;
  }

  return (
    <div>
      <button onClick={authorize} disabled={loading}>
        {loading ? "Sharing..." : "Share your address"}
      </button>
      {error && <p style={{ color: "red" }}>{error}</p>}
    </div>
  );
}
```

### Vanilla JS (no React)

```html
<script src="https://api.addrpass.com/widget.js"></script>
<div id="addrpass-btn"></div>
<script>
  new AddrPass({
    clientId: "ap_your_client_id",
    scope: "delivery",
    onToken: function(data) {
      console.log("Share token:", data.share_token);
    }
  }).renderButton("#addrpass-btn");
</script>
```

## API Reference

### `AddrPassClient`

| Method | Description |
|--------|-------------|
| `resolve(token, { pin }?)` | Resolve share token to address (PIN sent as `X-AddrPass-Pin` header) |
| `qrCodeURL(token)` | Get QR code image URL |
| `exchangeCode(code, redirectUri)` | Exchange OAuth code for tokens |
| `getAuthorizationURL(params)` | Generate OAuth consent URL |
| `listAddresses()` | List user's addresses |
| `createAddress(data)` | Create an address |
| `getAddress(id)` | Get address by ID |
| `updateAddress(id, data)` | Update address |
| `deleteAddress(id)` | Delete address |
| `createShare(data)` | Create a tokenized share |
| `listShares()` | List user's shares |
| `revokeShare(id)` | Revoke a share |
| `getAccessLogs(shareId)` | Get access logs for a share |
| `createLabel(shareId \| { share_token, window_start, window_end })` | Create a shipping label |
| `setLabelWindow(refCode, window)` | Set the delivery window (carrier) |
| `scanLabel(refCode, courierId)` | Courier scan: delivery address inside the window (carrier) |
| `markDelivered(refCode, courierId?)` | Mark delivered and expire the share (carrier) |
| `labelImageURL(refCode)` | Get label image URL |
| `createDelegation(data)` | Delegate share to business |
| `listDelegations(shareId)` | List delegations for share |
| `revokeDelegation(id)` | Revoke a delegation |

### React Components

| Export | Description |
|--------|-------------|
| `<AddrPassProvider>` | Context provider with OAuth config |
| `<AddrPassButton>` | Pre-styled "Share via AddrPass" button |
| `useAddrPass()` | Hook for custom UI (authorize, result, loading, error) |

## Self-Hosted

Point the SDK to your own instance:

```typescript
const client = new AddrPassClient({
  baseURL: "https://your-addrpass.example.com",
});
```

```tsx
<AddrPassProvider
  clientId="ap_xxx"
  redirectUri="..."
  appURL="https://your-addrpass.example.com"
  apiURL="https://api.your-addrpass.example.com"
>
```

## License

MIT — use freely in any project.
