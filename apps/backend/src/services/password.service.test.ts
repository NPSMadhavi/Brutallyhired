import assert from "node:assert/strict";
import test from "node:test";
import { hashPassword, verifyPassword } from "./password.service.js";

test("password hashes verify only for the original password", async () => {
  const hash = await hashPassword("correct horse battery staple");

  assert.equal(await verifyPassword("correct horse battery staple", hash), true);
  assert.equal(await verifyPassword("incorrect password", hash), false);
  assert.equal(await verifyPassword("anything", "not-a-valid-hash"), false);
});
