import { defineConfig } from 'oxfmt';

export default defineConfig({
  ignorePatterns: ['**/dist/**', 'src-rust/**', 'bun.lock'],
  arrowParens: 'avoid',
  bracketSpacing: true,
  printWidth: 100,
  semi: true,
  singleQuote: true,
  sortPackageJson: false,
  tabWidth: 2,
  trailingComma: 'all',
  useTabs: false,
});
