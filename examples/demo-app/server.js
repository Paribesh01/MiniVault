// A tiny app that can't start without its secret.
import { createServer } from "node:http";

if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL is missing");

const { hostname } = new URL(process.env.DATABASE_URL);
const server = createServer((_request, response) => response.end("Hello from the demo app\n"));
server.listen(process.env.DEMO_PORT ?? 3000, () => {
  console.log(`App is up. It would connect to the database at "${hostname}".`);
});
