import { describe, expect, it } from "vitest";
import { FakeModelClient } from "./model/fake-model-client.js";
import { runSmoke } from "./smoke.js";

const usage = { input_tokens: 1500, output_tokens: 150 };

describe("runSmoke", { timeout: 30_000 }, () => {
  it("prints the steps, the change and the cost", async () => {
    const model = new FakeModelClient([
      {
        content: [
          {
            type: "tool_use",
            id: "t1",
            name: "edit_file",
            input: {
              path: "cart.ts",
              old_text: "sum + item.price",
              new_text: "sum + item.price * item.quantity",
            },
          },
        ],
        stop_reason: "tool_use",
        usage,
      },
      {
        content: [{ type: "text", text: "Fixed." }],
        stop_reason: "end_turn",
        usage,
      },
    ]);
    const lines: string[] = [];

    await expect(runSmoke(model, (line) => lines.push(line))).resolves.toBe(
      true,
    );

    const output = lines.join("\n");
    expect(output).toContain("edit: cart.ts");
    expect(output).toContain("item.price * item.quantity");
    expect(output).toContain("says: Fixed.");
    expect(output).toContain("Cost: $0.000450");
  });

  it("fails when nothing was changed", async () => {
    const model = new FakeModelClient([
      {
        content: [{ type: "text", text: "No." }],
        stop_reason: "end_turn",
        usage,
      },
    ]);

    await expect(runSmoke(model, () => undefined)).resolves.toBe(false);
  });
});
