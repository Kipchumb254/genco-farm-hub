import assert from "node:assert/strict";
import { test } from "node:test";

import { backoff } from "../src/sync/backoff.ts";

test("retries increase exponentially, use jitter, and cap at one minute", () => {
  assert.equal(
    backoff(0, () => 0),
    500,
  );
  assert.equal(
    backoff(3, () => 1),
    8000,
  );
  assert.equal(
    backoff(12, () => 1),
    60000,
  );
});
