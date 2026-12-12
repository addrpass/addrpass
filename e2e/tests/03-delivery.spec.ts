// The delivery chain: the shop hands the order to a courier company, the
// company plans with the delivery zone, prints a label without an address,
// and the courier sees the door only by scanning inside the delivery window.
// Shop and courier company act through the published SDK, as their servers would.
import { API_URL, Inbox, activity, anOrder, download, expect, fromNow, holders, must, newBusiness, onPlan, openSection, readQR, refusal, test } from "./support";

test("an order travels from checkout to the door, and everyone loses access on delivery", async ({ world }) => {
  const { mara, tulip, passToken } = await anOrder(world);
  const swift = await newBusiness("Swift Parcel");
  const nosy = await newBusiness("Nosy Logistics");
  let reference = "";

  await test.step("the shop hands the order to its courier company: zone to plan, the door only by scan", async () => {
    const grant = await tulip.server.createDelegation({ share_token: passToken, to_business_id: swift.id, scope: "zone", scan_scope: "delivery", note: "order 4471" });
    expect(grant).toMatchObject({ scope: "zone", scan_scope: "delivery", active: true });
  });

  await test.step("the courier company can plan with the zone and cannot read the street", async () => {
    const read = await swift.server.resolve(passToken);
    expect(read.scope).toBe("zone");
    expect(read.address).toMatchObject({ city: "Amsterdam", post_code: "1015 CS", country: "NL" });
    expect(read.address.line1 ?? "").toBe("");
    expect(read.address.recipient ?? "").toBe("");
    expect(read.address.phone ?? "").toBe("");
  });

  await test.step("the label carries a reference and a zone, and no address", async () => {
    const made = await swift.server.createLabel({ share_token: passToken });
    reference = made.label.reference_code;
    expect(reference).toMatch(/^AP-[A-Z0-9]{4}-[A-Z0-9]{4}$/);
    expect(made.label.zone_code).toBe("NL-AMS-101");
    expect(JSON.stringify(made)).not.toContain("Keizersgracht");
    // What a passer-by gets from the printed label: the code, nothing else.
    const scanned = readQR(await download(`${API_URL}/api/v1/labels/${reference}/image`));
    expect(scanned).toBe(reference);
  });

  await test.step("a scan is refused until a delivery window is set and open", async () => {
    await expect(swift.server.scanLabel(reference, "0417")).rejects.toMatchObject({ status: 409 });
    await swift.server.setLabelWindow(reference, { window_start: fromNow(20 * 60), window_end: fromNow(24 * 60) });
    await expect(swift.server.scanLabel(reference, "0417")).rejects.toMatchObject(refusal(403, "delivery window has not opened yet"));
  });

  await test.step("on the day, a courier of another company cannot use the label", async () => {
    await swift.server.setLabelWindow(reference, { window_start: fromNow(-1), window_end: fromNow(4 * 60) });
    await expect(nosy.server.scanLabel(reference, "0099")).rejects.toMatchObject(refusal(403, "label belongs to a different business"));
  });

  await test.step("the courier scans at the door and sees where to deliver", async () => {
    const scan = await swift.server.scanLabel(reference, "0417");
    expect(scan.scope).toBe("delivery");
    expect(scan.address).toMatchObject({ recipient: "Mara Jansen", line1: "Keizersgracht 12", line2: "3rd floor", post_code: "1015 CS", city: "Amsterdam", country: "NL" });
    expect(scan.address.phone ?? "").toBe("");
  });

  await test.step("marking the parcel delivered ends access for the shop, the company and the courier", async () => {
    const done = await swift.server.markDelivered(reference, "0417");
    expect(done.label.delivered_at).toBeTruthy();
    await expect(tulip.server.resolve(passToken)).rejects.toMatchObject(refusal(410, "share has expired"));
    await expect(swift.server.resolve(passToken)).rejects.toMatchObject(refusal(410, "share has expired"));
    await expect(swift.server.scanLabel(reference, "0417")).rejects.toMatchObject({ status: 410 });
    // Marking it again changes nothing.
    await swift.server.markDelivered(reference, "0417");
  });

  await test.step("the shopper sees every party, scan and refusal in one log", async () => {
    const page = await world.browserOf(mara);
    await page.goto("/dashboard/activity/");
    await expect(activity(page, "Tulip Outdoor", "Read")).toContainText("Allowed");
    await expect(activity(page, "Swift Parcel", "Read")).toContainText("Allowed");
    const scans = activity(page, "Swift Parcel", "Scan at the door");
    await expect(scans.filter({ hasText: "window_not_set" })).toContainText("Refused");
    await expect(scans.filter({ hasText: "window_not_open" })).toContainText("Refused");
    await expect(scans.filter({ hasText: "already_delivered" })).toContainText("Refused");
    await expect(activity(page, "Nosy Logistics", "Scan at the door")).toContainText("wrong_business");
    const atTheDoor = scans.filter({ hasText: "Allowed" });
    await expect(atTheDoor).toContainText("Courier 0417");
    await expect(atTheDoor).toContainText(reference);
    await expect(activity(page, "Swift Parcel", "Marked delivered").first()).toContainText("Allowed");

    await openSection(page, "Passes");
    await expect(page.getByRole("row").filter({ hasText: "Home" })).toContainText("Expired");
  });

  await test.step("the courier company's own list shows the label as delivered", async () => {
    const page = await world.browserOf(swift.owner);
    await page.goto("/dashboard/business/deliveries/");
    const row = page.getByRole("row").filter({ hasText: reference });
    await expect(row).toContainText("NL-AMS-101");
    await expect(row).toContainText("Delivered");
  });
});

test("the shopper moves house before the parcel ships: the courier gets the new door", async ({ world }) => {
  const { mara, home, tulip, passToken } = await anOrder(world);
  const swift = await newBusiness("Swift Parcel");
  await tulip.server.createDelegation({ share_token: passToken, to_business_id: swift.id, scope: "zone", scan_scope: "delivery" });
  const { label } = await swift.server.createLabel({ share_token: passToken, window_start: fromNow(-1), window_end: fromNow(120) });

  await must(200, "PUT", `/api/v1/addresses/${home.id}`, { token: mara.token, body: { label: "Home", recipient: "Mara Jansen", line1: "Prinsengracht 7", post_code: "1016 HT", city: "Amsterdam", country: "NL" } });

  const scan = await swift.server.scanLabel(label.reference_code, "0417");
  expect(scan.address).toMatchObject({ line1: "Prinsengracht 7", post_code: "1016 HT" });
  expect((await tulip.server.resolve(passToken)).address.line1).toBe("Prinsengracht 7");
});

test("a courier company cannot get more than it was given, or pass more on", async ({ world }) => {
  const { tulip, passToken } = await anOrder(world);
  const swift = await newBusiness("Swift Parcel");
  const partner = await newBusiness("Canal Couriers");

  await test.step("without a grant it reads nothing and prints no label", async () => {
    await expect(swift.server.resolve(passToken)).rejects.toMatchObject({ status: 403 });
    await expect(swift.server.createLabel({ share_token: passToken })).rejects.toMatchObject({ status: 403 });
  });

  await test.step("with a zone grant and no scan right, its couriers see nothing at the door", async () => {
    await tulip.server.createDelegation({ share_token: passToken, to_business_id: swift.id, scope: "zone" });
    const { label } = await swift.server.createLabel({ share_token: passToken, window_start: fromNow(-1), window_end: fromNow(120) });
    await expect(swift.server.scanLabel(label.reference_code, "0417")).rejects.toMatchObject({ status: 403 });
  });

  await test.step("it cannot pass on a wider scope than it holds", async () => {
    await expect(swift.server.createDelegation({ share_token: passToken, to_business_id: partner.id, scope: "delivery" })).rejects.toMatchObject({ status: 400 });
    await expect(swift.server.createDelegation({ share_token: passToken, to_business_id: partner.id, scope: "zone", scan_scope: "delivery" })).rejects.toMatchObject({ status: 400 });
  });
});

test("the courier company passes the last mile to a partner, who delivers with a label of its own", async ({ world }) => {
  const { mara, tulip, passToken } = await anOrder(world);
  const swift = await newBusiness("Swift Parcel");
  const partner = await newBusiness("Canal Couriers");
  await tulip.server.createDelegation({ share_token: passToken, to_business_id: swift.id, scope: "zone", scan_scope: "delivery" });
  await swift.server.createDelegation({ share_token: passToken, to_business_id: partner.id, scope: "zone", scan_scope: "delivery", note: "last mile" });

  expect((await partner.server.resolve(passToken)).scope).toBe("zone");
  const { label } = await partner.server.createLabel({ share_token: passToken, window_start: fromNow(-1), window_end: fromNow(120) });
  const scan = await partner.server.scanLabel(label.reference_code, "c-12");
  expect(scan.address.line1).toBe("Keizersgracht 12");

  await test.step("the shopper sees the whole chain under the pass", async () => {
    const page = await world.browserOf(mara);
    await page.goto("/dashboard/passes/");
    await page.getByRole("button", { name: "Home" }).click();
    await expect(holders(page).filter({ hasText: "Swift Parcel" }).filter({ hasText: "passed on by Tulip Outdoor" })).toBeVisible();
    await expect(holders(page).filter({ hasText: "Canal Couriers" }).filter({ hasText: "passed on by Swift Parcel" })).toBeVisible();
  });
});

test("a delivery window has to be real: ordered, not over, and at most 72 hours", async ({ world }) => {
  const { tulip, passToken } = await anOrder(world);
  const swift = await newBusiness("Swift Parcel");
  await tulip.server.createDelegation({ share_token: passToken, to_business_id: swift.id, scope: "zone", scan_scope: "delivery" });
  const { label } = await swift.server.createLabel({ share_token: passToken });
  const set = (start: number, end: number) => swift.server.setLabelWindow(label.reference_code, { window_start: fromNow(start), window_end: fromNow(end) });

  await expect(set(120, 60)).rejects.toMatchObject({ status: 400 });
  await expect(set(-180, -60)).rejects.toMatchObject({ status: 400 });
  await expect(set(0, 73 * 60)).rejects.toMatchObject({ status: 400 });
  await expect(set(0, 71 * 60)).resolves.toMatchObject({ label: { reference_code: label.reference_code } });

  await test.step("after the window has closed the scan is refused", async () => {
    await set(-10, 0.02);
    await new Promise((r) => setTimeout(r, 1800));
    await expect(swift.server.scanLabel(label.reference_code, "0417")).rejects.toMatchObject(refusal(403, /window/));
  });
});

test("the pass owner is told of every read, scan and delivery by signed webhook", async ({ world }) => {
  const { mara, tulip, passToken } = await anOrder(world);
  const swift = await newBusiness("Swift Parcel");
  const inbox = await world.inbox();
  await onPlan(mara, "pro"); // the plan webhooks come with
  const hook = await must(201, "POST", "/api/v1/webhooks", { token: mara.token, body: { url: inbox.url, events: ["access", "scan", "delivered"] } });

  await tulip.server.resolve(passToken);
  await tulip.server.createDelegation({ share_token: passToken, to_business_id: swift.id, scope: "zone", scan_scope: "delivery" });
  const { label } = await swift.server.createLabel({ share_token: passToken, window_start: fromNow(-1), window_end: fromNow(120) });
  await swift.server.scanLabel(label.reference_code, "0417");
  await swift.server.markDelivered(label.reference_code, "0417");

  const [read] = await inbox.received("access");
  expect(read.body.data).toMatchObject({ business_name: "Tulip Outdoor", scope: "delivery" });
  const [scan] = await inbox.received("scan");
  expect(scan.body.data).toMatchObject({ business_name: "Swift Parcel", courier_id: "0417", outcome: "allowed", label_reference: label.reference_code });
  const [delivered] = await inbox.received("delivered");
  expect(delivered.body.data).toMatchObject({ business_name: "Swift Parcel", label_reference: label.reference_code });

  for (const call of inbox.calls) {
    expect(call.signature).toMatch(/^sha256=[0-9a-f]{64}$/);
    expect(Inbox.signedWith(hook.secret, call), `the ${call.event} call is signed with the subscriber's secret`).toBe(true);
    expect(Inbox.signedWith("another secret", call)).toBe(false);
    // A webhook says what happened. It never carries the address.
    expect(call.raw).not.toContain("Keizersgracht");
  }
});
