// Where the parts of the system under test live. Everything is on this
// machine: the suite cannot be pointed at a real installation.

// Settings of this machine, such as the database address, may live in e2e/.env.
try {
  process.loadEnvFile(new URL("../.env", import.meta.url));
} catch {
  /* no file: the defaults below apply */
}

export const WEB_PORT = 4310;
export const API_PORT = 4311;
export const WEB_URL = `http://localhost:${WEB_PORT}`;
export const API_URL = `http://localhost:${API_PORT}`;

/**
 * The database the API creates from scratch for each run. Its name must end in
 * "_e2e"; the API refuses any other. The default is the PostgreSQL of
 * docker/docker-compose.yml.
 */
export const DATABASE_URL = process.env.E2E_DATABASE_URL || "postgres://addrpass:addrpass@localhost:5432/addrpass_e2e?sslmode=disable";
