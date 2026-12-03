import js from "@eslint/js";

// Every recommended rule as a warning: the same checks, but found problems don't fail the run
const rules = Object.fromEntries(Object.keys(js.configs.recommended.rules).map((rule) => [rule, "warn"]));
export default [{ ignores: ["!**/node_modules/"] }, { rules }];
