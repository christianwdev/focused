import { defineConfig } from 'oxlint';

export default defineConfig({
  categories: {
    correctness: 'error',
    suspicious: 'error',
  },
  plugins: ['eslint', 'typescript', 'oxc', 'import', 'promise', 'unicorn'],
  jsPlugins: [{ name: '@stylistic', specifier: '@stylistic/eslint-plugin' }],
  env: {
    builtin: true,
    node: true,
  },
  ignorePatterns: ['**/node_modules/**', 'src-rust/**', 'dist/**', '*.config.ts'],
  rules: {
    'import/no-unassigned-import': 'off',
    'eslint/no-var': 'error',
    'eslint/prefer-const': 'error',
    'eslint/no-void': 'error',
    'eslint/no-extra-boolean-cast': ['error', { enforceForInnerExpressions: true }],
    'eslint/no-new-wrappers': 'error',
    'eslint/no-unused-vars': [
      'error',
      {
        ignoreRestSiblings: true,
        argsIgnorePattern: '^_',
        varsIgnorePattern: '^_',
        caughtErrorsIgnorePattern: '^_',
      },
    ],
    'eslint/prefer-object-spread': 'error',
    'eslint/eqeqeq': 'error',
    'eslint/no-underscore-dangle': ['error', { allow: ['_id'] }],
    'eslint/max-lines': ['error', { max: 300, skipBlankLines: true, skipComments: true }],
    'eslint/max-lines-per-function': [
      'error',
      { max: 140, skipBlankLines: true, skipComments: true },
    ],
    'eslint/max-depth': ['error', 4],
    'eslint/no-nested-ternary': 'error',
    'eslint/no-else-return': 'error',
    'oxc/no-accumulating-spread': 'error',
    'typescript/ban-ts-comment': 'error',
    'typescript/consistent-type-imports': [
      'error',
      { prefer: 'type-imports', fixStyle: 'separate-type-imports' },
    ],
    'typescript/no-explicit-any': 'error',
    'typescript/no-non-null-assertion': 'error',
    'typescript/no-unnecessary-type-conversion': 'error',
    'unicorn/prefer-node-protocol': 'error',
    'typescript/no-floating-promises': 'error',
    'typescript/no-misused-promises': [
      'error',
      {
        checksVoidReturn: {
          attributes: false,
        },
      },
    ],
    'typescript/await-thenable': 'error',
    'typescript/no-unsafe-argument': 'error',
    'typescript/no-unsafe-assignment': 'error',
    'typescript/no-unsafe-call': 'error',
    'typescript/no-unsafe-member-access': 'error',
    'typescript/no-unsafe-return': 'error',
    'typescript/no-unsafe-type-assertion': 'error',
    'typescript/no-unnecessary-type-assertion': 'error',
    'typescript/restrict-template-expressions': 'error',
    'typescript/switch-exhaustiveness-check': 'error',
    'typescript/prefer-promise-reject-errors': 'error',
    'typescript/only-throw-error': 'error',
    'typescript/no-base-to-string': 'error',
    '@stylistic/no-multiple-empty-lines': ['error', { max: 1, maxBOF: 0, maxEOF: 0 }],
    '@stylistic/lines-around-comment': [
      'error',
      {
        beforeLineComment: true,
        allowBlockStart: true,
        allowClassStart: true,
        allowObjectStart: true,
        allowArrayStart: true,
        allowTypeStart: true,
        allowInterfaceStart: true,
        allowEnumStart: true,
        allowModuleStart: true,
      },
    ],
    '@stylistic/padding-line-between-statements': [
      'error',
      { blankLine: 'always', prev: 'import', next: '*' },
      { blankLine: 'any', prev: 'import', next: 'import' },
      {
        blankLine: 'always',
        prev: '*',
        next: ['export', 'function', 'class', 'interface', 'type'],
      },
      {
        blankLine: 'always',
        prev: ['function', 'class', 'interface', 'type'],
        next: '*',
      },
      {
        blankLine: 'always',
        prev: '*',
        next: ['multiline-const', 'multiline-let', 'multiline-var', 'multiline-expression'],
      },
      {
        blankLine: 'always',
        prev: ['multiline-const', 'multiline-let', 'multiline-var', 'multiline-expression'],
        next: '*',
      },
      {
        blankLine: 'always',
        prev: '*',
        next: ['return', 'if', 'switch', 'try', 'for', 'while', 'do'],
      },
      { blankLine: 'always', prev: 'block-like', next: '*' },
    ],
  },
  overrides: [
    {
      files: ['src/**/*.{ts,tsx}'],
      plugins: ['eslint', 'typescript', 'oxc', 'import', 'promise', 'unicorn', 'react', 'jsx-a11y'],
      env: {
        builtin: true,
        browser: true,
      },
      rules: {
        'react/react-in-jsx-scope': 'off',
        'react/rules-of-hooks': 'error',
        'react/exhaustive-deps': 'error',
        'react/error-boundaries': 'error',
        'react/globals': 'error',
        'react/immutability': 'error',
        'react/incompatible-library': 'error',
        'react/preserve-manual-memoization': 'error',
        'react/purity': 'error',
        'react/refs': 'error',
        'react/set-state-in-effect': 'error',
        'react/set-state-in-render': 'error',
        'react/static-components': 'error',
        'react/unsupported-syntax': 'error',
        'react/use-memo': 'error',
        'react/no-deriving-state-in-effects': 'error',
        'react/no-unstable-nested-components': 'error',
        'react/no-array-index-key': 'error',
        'react/button-has-type': 'error',
        'react/jsx-no-useless-fragment': 'error',
        'react/jsx-fragments': ['error', 'syntax'],
        'react/function-component-definition': [
          'error',
          {
            namedComponents: 'function-declaration',
            unnamedComponents: 'arrow-function',
          },
        ],
        'react/self-closing-comp': 'error',
        'react/jsx-boolean-value': ['error', 'never'],
        'react/jsx-curly-brace-presence': ['error', { props: 'never', children: 'never' }],
        'react/jsx-max-depth': ['error', { max: 6 }],
        'jsx-a11y/click-events-have-key-events': 'off',
        'jsx-a11y/no-static-element-interactions': 'off',
        'jsx-a11y/no-autofocus': 'off',
      },
    },
    {
      files: ['src/**/*.test.{ts,tsx}'],
      rules: {
        'eslint/max-lines': 'off',
        'eslint/max-lines-per-function': 'off',
      },
    },
    {
      files: ['shared/**/*.ts'],
      rules: {
        'eslint/no-restricted-imports': [
          'error',
          {
            patterns: [
              {
                group: ['../src/*', '../src/**', 'react', 'react-dom'],
                message:
                  'shared/ defines cross-boundary contracts and must not depend on src/ or React.',
              },
            ],
          },
        ],
      },
    },
    {
      files: ['src/utils/**/*.ts'],
      rules: {
        'eslint/no-restricted-imports': [
          'error',
          {
            patterns: [
              {
                group: ['react', 'react-dom', '../components/*', '../hooks/*', '../bridge/*'],
                message:
                  'src/utils/ must remain pure and independent of React UI or the native bridge.',
              },
            ],
          },
        ],
      },
    },
    {
      files: ['src/components/**/*.{ts,tsx}'],
      rules: {
        'eslint/no-restricted-imports': [
          'error',
          {
            patterns: [
              {
                group: ['../bridge/*', '../../bridge/*', '**/bridge/*'],
                message:
                  'UI components should receive actions via props/hooks instead of importing the native bridge directly.',
              },
            ],
          },
        ],
      },
    },
  ],
});
