// The owner stays in control after the address has been handed over:
// revoke the whole pass, withdraw one business, or grant one by hand.
import { activity, anOrder, expect, fromNow, holders, issuePass, newBusiness, newPerson, passDetail, refusal, storeAddress, test } from "./support";

test("the shopper revokes the pass while the parcel is on its way: shop, courier company and courier lose access at once", async ({ world }) => {
  const { mara, tulip, passToken } = await anOrder(world);
  const swift = await newBusiness("Swift Parcel");
  await tulip.server.createDelegation({ share_token: passToken, to_business_id: swift.id, scope: "zone", scan_scope: "delivery" });
  const { label } = await swift.server.createLabel({ share_token: passToken, window_start: fromNow(-1), window_end: fromNow(120) });
  expect((await swift.server.scanLabel(label.reference_code, "0417")).address.line1).toBe("Keizersgracht 12");

  const page = await world.browserOf(mara);
  await page.goto("/dashboard/passes/");
  await page.getByRole("button", { name: "Home" }).click();
  await passDetail(page).getByRole("button", { name: "Revoke pass" }).click();
  await page.getByRole("dialog", { name: "Revoke this pass?" }).getByRole("button", { name: "Revoke pass" }).click();
  await expect(passDetail(page)).toContainText("Revoked");

  await expect(tulip.server.resolve(passToken)).rejects.toMatchObject(refusal(410, "share has been revoked"));
  await expect(swift.server.resolve(passToken)).rejects.toMatchObject(refusal(410, "share has been revoked"));
  await expect(swift.server.scanLabel(label.reference_code, "0417")).rejects.toMatchObject({ status: 410 });

  await page.goto("/dashboard/activity/");
  await expect(activity(page, "Swift Parcel", "Scan at the door").filter({ hasText: "share_revoked" })).toContainText("Refused");
});

test("the shopper withdraws the courier company's access and the shop keeps its own", async ({ world }) => {
  const { mara, tulip, passToken } = await anOrder(world);
  const swift = await newBusiness("Swift Parcel");
  await tulip.server.createDelegation({ share_token: passToken, to_business_id: swift.id, scope: "zone", scan_scope: "delivery" });
  const { label } = await swift.server.createLabel({ share_token: passToken, window_start: fromNow(-1), window_end: fromNow(120) });
  await swift.server.resolve(passToken);

  const page = await world.browserOf(mara);
  await page.goto("/dashboard/passes/");
  await page.getByRole("button", { name: "Home" }).click();
  const holder = holders(page).filter({ hasText: "Swift Parcel" });
  await expect(holder).toContainText("Zone");
  await expect(holder).toContainText("passed on by Tulip Outdoor");
  await expect(holder).toContainText("1 read");
  await holder.getByRole("button", { name: "Revoke access of Swift Parcel" }).click();
  await expect(holder).toContainText("Revoked");

  await expect(swift.server.resolve(passToken)).rejects.toMatchObject({ status: 403 });
  await expect(swift.server.scanLabel(label.reference_code, "0417")).rejects.toMatchObject({ status: 403 });
  expect((await tulip.server.resolve(passToken)).address.line1).toBe("Keizersgracht 12");
});

test("an owner grants a business access to a pass by its Business ID", async ({ world }) => {
  const mara = await newPerson();
  const home = await storeAddress(mara);
  const pass = await issuePass(mara, home.id, { scope: "delivery" });
  const movers = await newBusiness("Grachten Movers");

  const page = await world.browserOf(mara);
  await page.goto("/dashboard/passes/");
  await page.getByRole("button", { name: "Home" }).click();
  const detail = passDetail(page);
  await detail.getByRole("button", { name: "Grant a business access" }).click();
  await detail.getByLabel("Business ID").fill(movers.id);
  await detail.getByLabel("Scope").selectOption("zone");
  await detail.getByRole("button", { name: "Grant access" }).click();
  const holder = holders(page).filter({ hasText: "Grachten Movers" });
  await expect(holder).toContainText("Zone");
  await expect(holder).toContainText("0 reads");

  await test.step("a Business ID that does not exist is refused with a message", async () => {
    await detail.getByRole("button", { name: "Grant a business access" }).click();
    await detail.getByLabel("Business ID").fill("00000000-0000-4000-8000-000000000000");
    await detail.getByRole("button", { name: "Grant access" }).click();
    await expect(detail.getByRole("alert")).toBeVisible();
    await detail.getByRole("button", { name: "Cancel" }).click();
  });

  await test.step("the business reads the zone with its own credentials, and sees the grant in its console", async () => {
    const read = await movers.server.resolve(pass.token);
    expect(read.scope).toBe("zone");
    expect(read.address.line1 ?? "").toBe("");

    const theirs = await world.browserOf(movers.owner);
    await theirs.goto("/dashboard/business/");
    const grants = theirs.getByRole("region", { name: "Access granted to Grachten Movers" });
    const row = grants.getByRole("row").filter({ hasText: "The address owner" });
    await expect(row).toContainText("Zone");
    await expect(row).toContainText("Active");
  });
});
