import tseslint from "typescript-eslint";

export default tseslint.config(...tseslint.configs.recommended, {
  rules: {
    "no-restricted-globals": ["error", { name: "parseFloat", message: "Money is integer cents. Use parseMoney() from @poker/core." }],
  },
});
