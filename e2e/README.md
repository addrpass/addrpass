# End-to-end tests

The suite runs AddrPass as a whole and follows the people who use it: a person
who shares an address, a shopper at a checkout, a shop, a courier company and
the courier at the door. Each test is one thing one of them can do, written in
the words of that person.

## Run

Needs Node 22, Go, and PostgreSQL 16 on this machine (`docker compose up db`
in `docker/` is enough).

```bash
cd e2e
npm run setup        # once: installs, builds the SDK, downloads Chromium
npm test             # builds the site, starts everything, runs every test
```

| Command | Use |
| --- | --- |
| `npm test -- tests/03` | One file. |
| `npm test -- --project=desktop` | Desktop only. The `phone` project repeats the tests tagged `@phone` on a phone screen. |
| `E2E_SKIP_BUILD=1 npm test` | Reuse the last build of the site and the SDK. Use it while writing tests, not after changing `apps/web` or `packages/sdk-js`. |
| `npm run test:gaps` | Only the known gaps (see below). `npm test -- --grep-invert @gap` leaves them out. |
| `npm run test:ui` | Playwright's window, to watch and step through a test. |
| `npm run report` | The report of the last run, with a trace and a screenshot of every failure. |

The database is `addrpass_e2e` on the server of the docker-compose file. To
use another server, put `E2E_DATABASE_URL=postgres://…/something_e2e` in
`e2e/.env`. **The database is dropped and created again on every run.** The
test server refuses a name that does not end in `_e2e`.

The site is served on port 4310 and the API on 4311.

## What is real and what is a stand-in

| Part | In a test run |
| --- | --- |
| API | The real router and services, from `apps/api`, started by `apps/api/cmd/e2e-server`. |
| Database | Real PostgreSQL. Created empty for the run, every migration applied in order. |
| Website | The real static build of `apps/web`, built against the local API into `apps/web/build/e2e`. `apps/web/out`, the folder that is deployed, is not touched. Served the way Cloudflare serves it: closing slash redirects, the not-found handling of `wrangler.toml`, and whole files only (no byte ranges). |
| SDK | The real `@addrpass/sdk`, built from `packages/sdk-js` at the start of the run. Every call a business makes goes through it. |
| Browser | Chromium, driven by Playwright. Each party of a test has a browser of their own. A page can reach this machine only: a request to anywhere else, the real addrpass.com included, is stopped and fails the test. |
| Email | Not sent. The test server keeps each message and the tests read the codes from it. Scaleway is not contacted. |
| A shop | A stand-in website and server (`harness/shop.ts`): a checkout page, a return address, and an order table that stores the token. It uses the SDK as a real shop would. |
| A webhook receiver | A stand-in server (`harness/inbox.ts`) that records calls and checks signatures. |
| Rate limits | Real, but switched off except in the tests about them. All tests come from one address. |
| Plans | Real limits. A test puts an account on a paid plan directly, because only a payment does that otherwise. Stripe is not contacted. |

The test server (`apps/api/cmd/e2e-server`) is the production router plus a few
routes under `/__e2e/` to read captured mail, switch the rate limits, set a
plan, and search the database for a piece of text. It is not in the Docker
image, it starts only with `APP_ENV=development` and a database named
`…_e2e`, and it listens on this machine's loopback addresses only.

Not covered: the browser extension, real email delivery, payment, browsers
other than Chromium, and load.

## The journeys

| File | Follows |
| --- | --- |
| `01-share-with-a-person` | A person stores an address, issues a pass and gives the link to a friend. Scopes, PIN, access limit, expiry, revoke, delete, QR code. What a copy of the database shows. |
| `02-checkout` | A shopper approves, narrows or declines a shop's request. The shop confirms the order and stores a token. Who else that token works for: nobody. |
| `03-delivery` | Shop to courier company to courier: zone for planning, a label without an address, the door only by scan inside the delivery window, everything ends on delivery. Moving house, passing the job on, signed webhooks. |
| `04-owner-control` | The owner revokes the pass mid-delivery, withdraws one business, grants one by hand. |
| `05-account` | Sign-up with an emailed code, sign in and out, forgotten password, change of password, deletion. |
| `06-business-console` | A business registers and creates its API key, sign-in app and webhook in the dashboard, and each is then used for real. |
| `07-limits` | The limits of the free plan, what a paid plan lifts, and the rate limit on sign-in. |
| `08-sdk` | The rest of the SDK's surface: loading, personal use, PIN, errors, token reuse. |
| `09-public-pages` | Every public page loads without errors, has one main heading and fits a phone. Navigation, pricing numbers. |
| `10-known-gaps` | See below. |
| `12-paid-plans` | A free account buys Pro or Business, monthly or yearly, and the limits lift. Cancelling keeps the plan until the paid period ends. A visitor who picks a plan on the pricing page creates an account and lands on the purchase. Deleting an account ends its subscription. Payments go to a stand-in Stripe inside the test API; Stripe is never called. |
| `11-address-requests` | A person collects addresses with one link. A guest without an account signs up and answers. Only the collector reads the answer; a move shows as changed; export, withdrawal, closing, deleting, and whose plan the limits belong to. |

## Known gaps

`10-known-gaps.spec.ts` holds the places where the product says one thing and
does another today. Each test names the sentence it rests on, a line of the
website, the dashboard, the pricing page or the SDK's guide:

```ts
test("a refused read is in the owner's log", promise("Every read, courier scan and refusal across your passes, newest first.", "dashboard, Activity"), async ({ world, notYet }) => {
  // set-up: has to succeed, like in any other test
  await notYet(/No refused attempt\./, () => /* the promised behaviour */);
});
```

The check inside `notYet` must fail, and in the way the pattern describes. So a
known-gap test

- passes while the gap is open, which keeps the suite green and the gap listed;
- fails the day the product keeps its word: move the check into the journey it
  belongs to and delete it here;
- fails when the product starts to fail in another way than recorded.

A new gap goes here only with a sentence the product itself publishes. An
opinion about how the product should behave is not a known gap.

## Writing a test

- The title says what a person can do or what they are protected from. It
  names no endpoint and no component.
- Find things on a page the way a person does: by role and visible name
  (`getByRole`, `getByLabel`). No CSS classes, no test ids.
- One journey is about one thing. What must exist before it starts (an
  account, a business with its keys, a placed order) is made over the API by
  the helpers in `tests/support.ts`: `newPerson`, `storeAddress`, `issuePass`,
  `newBusiness`, `anOrder`.
- Each party gets a browser of their own: `world.browserOf(person)`.
- A business acts through the SDK (`business.server`), as its server would.
- Every test makes its own people with fresh email addresses, so tests do not
  depend on each other and can run in any order.
