import { defineConfig, globalIgnores } from 'eslint/config';
import js from '@eslint/js';
import globals from 'globals';
import tseslint from 'typescript-eslint';

export default defineConfig([
  globalIgnores(['dist/**', 'node_modules/**']),
  js.configs.recommended,
  tseslint.configs.recommended,
  {
    languageOptions: { globals: globals.node },
    rules: {
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_' }],
      eqeqeq: ['error', 'always'],
      // The control-character regexes are deliberate input validation (reject \x00-\x1f).
      'no-control-regex': 'off',
      // Default values before try/catch are kept as defensive initialisation.
      'no-useless-assignment': 'off',
      // Targets below ES2022 do not support Error({ cause }).
      'preserve-caught-error': 'off'
    }
  },
  {
    // Main-process helpers written as CommonJS.
    files: ['src/preload.js', 'src/dev-main.cjs'],
    languageOptions: { sourceType: 'commonjs', globals: globals.node },
    rules: { '@typescript-eslint/no-require-imports': 'off' }
  },
  {
    // Sandboxed renderer: browser globals only, no Node.
    files: ['src/renderer/**/*.js'],
    languageOptions: { sourceType: 'script', globals: { ...globals.browser, tapbridge: 'readonly' } }
  }
]);
