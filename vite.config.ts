import { presets } from "@effect/tsgo/oxlint-presets";
import { Record } from "effect";
import { defineConfig } from "vite-plus";

const rules: Record<string, "error"> = { "effecttsgo/prefer-schema-over-json": "error" };
for (const preset of Record.values(presets)) {
  for (const name in preset.rules) rules[name] = "error";
}

export default defineConfig({
  lint: {
    options: { typeAware: true, typeCheck: true },
    plugins: ["typescript", "unicorn", "oxc", ...(presets.strict.plugins ?? [])],
    categories: { correctness: "error" },
    rules,
  },
  pack: { entry: ["src/index.ts", "src/browser.ts"], dts: true },
});
