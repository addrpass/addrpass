// Builds the SDK before the tests load it, so the suite always runs against
// the SDK source in this checkout and works on a fresh clone. The build goes
// to packages/sdk-js/dist, the same place `npm run build` puts it.
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";

export default function globalSetup() {
  const sdk = fileURLToPath(new URL("../../packages/sdk-js/", import.meta.url));
  if (process.env.E2E_SKIP_BUILD && existsSync(`${sdk}dist/index.js`)) return;
  execFileSync("npm", ["run", "build", "--silent"], { cwd: sdk, stdio: ["ignore", "ignore", "inherit"] });
}
