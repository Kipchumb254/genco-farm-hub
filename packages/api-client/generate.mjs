import { writeFile } from "node:fs/promises";

import openapiTS, { astToString } from "openapi-typescript";

const source = new URL(process.env.GENCO_SCHEMA_URL ?? "http://localhost:8000/api/schema/");
const schema = await openapiTS(source);
await writeFile(new URL("src/schema.d.ts", import.meta.url), astToString(schema));
