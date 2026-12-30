import { Record, String } from "effect";
import { expect, it } from "vite-plus/test";
import schema from "../node_modules/@effect/tsgo/oxlint-schema.json" with { type: "json" };
import config from "../vite.config";

it("sets every installed Effect diagnostic to error", () => {
  const rules = Record.filter(schema.definitions.DummyRuleMap.properties, (_, name) =>
    String.startsWith(name, "effecttsgo/"),
  );
  expect(config.lint?.plugins).toContain("effecttsgo");
  expect(config.lint?.options?.typeAware).toBe(true);
  expect(config.lint?.rules).toEqual(Record.map(rules, () => "error"));
});
