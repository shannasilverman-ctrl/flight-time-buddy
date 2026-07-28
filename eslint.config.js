import js from '@eslint/js';
import globals from 'globals';
import tseslint from 'typescript-eslint';
import reactHooks from 'eslint-plugin-react-hooks';
import reactRefresh from 'eslint-plugin-react-refresh';

/*
 * Until now this project had no linter, and HARNESS-CHECKLIST.md was careful to
 * report that as "UNAVAILABLE, never claimed" rather than quietly passing. This
 * config closes that gap.
 *
 * Deliberately NOT type-aware. `tsc -b` already runs over the same files and is
 * the authority on types; a second type-aware pass would double the build cost
 * to re-derive what the typechecker already knows. What ESLint adds here is the
 * class of bug tsc cannot see: violated hook rules, and bindings that survive a
 * refactor after their last use.
 */
export default tseslint.config(
  {
    // Build output, vendored data, and the dependency tree are not ours to lint.
    ignores: ['dist/**', 'node_modules/**', 'coverage/**', '*.tsbuildinfo'],
  },

  // ---- Application source: React + TypeScript, browser runtime ----
  {
    files: ['src/**/*.{ts,tsx}'],
    extends: [js.configs.recommended, ...tseslint.configs.recommended],
    languageOptions: {
      ecmaVersion: 2022,
      globals: {
        ...globals.browser,
        // Stamped in by vite.config.ts `define`, so it exists at runtime but
        // appears undeclared to a config that does not read the Vite config.
        __BUILD_ID__: 'readonly',
      },
    },
    plugins: {
      'react-hooks': reactHooks,
      'react-refresh': reactRefresh,
    },
    rules: {
      ...reactHooks.configs.recommended.rules,
      'react-refresh/only-export-components': [
        'warn',
        { allowConstantExport: true },
      ],
      // An unused parameter is often intentional (a callback that ignores its
      // second argument); an unused local rarely is. Underscore opts out.
      '@typescript-eslint/no-unused-vars': [
        'error',
        {
          argsIgnorePattern: '^_',
          varsIgnorePattern: '^_',
          caughtErrorsIgnorePattern: '^_',
        },
      ],
      /*
       * ics.ts strips U+202F (narrow no-break space) out of
       * `toLocaleTimeString` output, which means the character has to appear
       * literally in the regex that matches it. Flagging that is the rule
       * working as designed on code where the irregular character is the
       * entire point, so exempt quoted forms and keep the check on code.
       */
      'no-irregular-whitespace': [
        'error',
        { skipStrings: true, skipRegExps: true, skipTemplates: true },
      ],
    },
  },

  // ---- Tests: same rules, plus the Vitest globals-free API is imported, so
  // nothing extra is needed beyond allowing non-null assertions on fixtures. ----
  {
    files: ['src/**/*.test.{ts,tsx}'],
    rules: {
      '@typescript-eslint/no-non-null-assertion': 'off',
    },
  },

  // ---- Build and verification scripts: Node, ESM, plain JS ----
  // These drive Playwright, so a script is Node at the top level but contains
  // browser code inside every page.evaluate() callback. Both global sets are
  // legitimately in scope within one file; without the browser set, `document`
  // and `window` inside an evaluate body read as 19 undefined variables.
  {
    files: ['scripts/**/*.mjs', '*.config.js'],
    extends: [js.configs.recommended],
    languageOptions: {
      ecmaVersion: 2022,
      sourceType: 'module',
      globals: { ...globals.node, ...globals.browser },
    },
  },

  // ---- Vite/Tailwind/PostCSS config written in TypeScript ----
  {
    files: ['*.config.ts'],
    extends: [js.configs.recommended, ...tseslint.configs.recommended],
    languageOptions: {
      ecmaVersion: 2022,
      sourceType: 'module',
      globals: globals.node,
    },
  },

  // ---- Static scripts served verbatim from public/ ----
  // These ship to the browser unbundled and unminified. sw.js additionally runs
  // in a service worker scope, which has its own globals.
  {
    files: ['public/**/*.js'],
    extends: [js.configs.recommended],
    languageOptions: {
      ecmaVersion: 2022,
      sourceType: 'script',
      globals: { ...globals.browser, ...globals.serviceworker },
    },
    rules: {
      /*
       * recover.js is the script that rescues a browser stuck on a poisoned
       * cache, so it runs before the app boots and has to survive the oldest
       * engine that might be holding the bad entry. It is written in ES5 on
       * purpose — `var`, no optional catch binding. Its four `catch (e)` blocks
       * discard the error deliberately (storage throws in private mode; the
       * recovery must continue regardless). Modernising them to `catch {}` to
       * satisfy a linter would raise that script's baseline for no benefit.
       */
      'no-unused-vars': ['error', { caughtErrors: 'none' }],
    },
  },
);
