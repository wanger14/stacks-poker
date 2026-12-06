import tseslint from "typescript-eslint";

export default tseslint.config(
  ...tseslint.configs.recommended,
  {
    rules: {
      // Money must never be a float: forbid parseFloat in core.
      "no-restricted-globals": ["error", { name: "parseFloat", message: "Money is integer cents. Use parseMoney()." }],
      "no-restricted-properties": ["error", { object: "Number", property: "parseFloat", message: "Money is integer cents. Use parseMoney()." }],
    },
  },
  // API tests poke at loosely-typed JSON responses.
  { files: ["test/**"], rules: { "@typescript-eslint/no-explicit-any": "off" } },
);
