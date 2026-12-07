import { describe, expect, it } from "vitest";
import { extractBearerToken, mapRoleKeysToAppRole } from "../../server/auth";
import type { Request } from "express";

describe("Supabase role key mapping & bearer extraction", () => {
  it("maps super_admin and admin to ADMIN", () => {
    expect(mapRoleKeysToAppRole(["super_admin"])).toBe("ADMIN");
    expect(mapRoleKeysToAppRole(["admin"])).toBe("ADMIN");
    expect(mapRoleKeysToAppRole(["order_staff"])).toBe("ORDER_STAFF");
    expect(mapRoleKeysToAppRole(["delivery_staff"])).toBe("DELIVERY_STAFF");
    expect(mapRoleKeysToAppRole([])).toBe("CUSTOMER");
  });

  it("extracts Bearer tokens safely", () => {
    expect(
      extractBearerToken({ headers: { authorization: "Bearer abc.def" } } as unknown as Request),
    ).toBe("abc.def");
    expect(extractBearerToken({ headers: {} } as unknown as Request)).toBeNull();
  });
});
