import create from "openapi-fetch";
import type { paths } from "./schema.js";

export function createClient(baseUrl: string, getToken: () => string | null | Promise<string | null>) {
  const client = create<paths>({ baseUrl });
  client.use({
    async onRequest({ request }) {
      const token = await getToken();
      if (token) request.headers.set("Authorization", `Bearer ${token}`);
      return request;
    },
  });
  return client;
}
