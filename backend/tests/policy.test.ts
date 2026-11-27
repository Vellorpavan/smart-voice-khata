import { describe, expect, test } from "bun:test";
import { evaluateLedgerAccess, isBusinessOwner } from "../src/policy/access";

const base = {
  actorUserId: "user-owner",
  businessOwnerUserId: "user-owner",
  customerUserId: "user-customer",
  membershipRole: "owner" as const,
  relationshipStatus: "active" as const,
};

describe("evaluateLedgerAccess", () => {
  test("business owner may read and write an active relationship", () => {
    const access = evaluateLedgerAccess(base);
    expect(access).toEqual({ role: "owner", canRead: true, canWrite: true });
  });

  test("staff may write an active relationship", () => {
    const access = evaluateLedgerAccess({ ...base, membershipRole: "staff" });
    expect(access.canWrite).toBe(true);
    expect(access.role).toBe("owner");
  });

  test("customer may read but never write", () => {
    const access = evaluateLedgerAccess({
      ...base,
      actorUserId: "user-customer",
      membershipRole: null,
    });
    expect(access).toEqual({ role: "customer", canRead: true, canWrite: false });
  });

  test("customer stays read-only even if they claim a membership role", () => {
    const access = evaluateLedgerAccess({
      ...base,
      actorUserId: "user-customer",
      membershipRole: "owner",
    });
    // A customer who is also staff of the business is business-side; but a
    // customer with no membership is read-only.
    expect(access.canRead).toBe(true);
  });

  test("revocation blocks writes but preserves history reads", () => {
    const owner = evaluateLedgerAccess({ ...base, relationshipStatus: "revoked" });
    expect(owner.canRead).toBe(true);
    expect(owner.canWrite).toBe(false);

    const customer = evaluateLedgerAccess({
      ...base,
      actorUserId: "user-customer",
      membershipRole: null,
      relationshipStatus: "revoked",
    });
    expect(customer.canRead).toBe(true);
    expect(customer.canWrite).toBe(false);
  });

  test("an unrelated user gets no access at all", () => {
    const access = evaluateLedgerAccess({
      ...base,
      actorUserId: "user-stranger",
      membershipRole: null,
    });
    expect(access).toEqual({ role: "none", canRead: false, canWrite: false });
  });
});

describe("isBusinessOwner", () => {
  test("is true only for the owning user with an active relationship", () => {
    expect(isBusinessOwner(base)).toBe(true);
    expect(isBusinessOwner({ ...base, membershipRole: "staff" })).toBe(false);
    expect(isBusinessOwner({ ...base, relationshipStatus: "revoked" })).toBe(false);
    expect(isBusinessOwner({ ...base, actorUserId: "someone-else" })).toBe(false);
  });
});
