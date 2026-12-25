import { APP_NAME } from "@mane/shared";
import { describe, expect, it } from "vitest";

describe("workspace setup", () => {
  it("resolves @mane/shared from @mane/core", () => {
    expect(APP_NAME).toBe("Mane");
  });
});
