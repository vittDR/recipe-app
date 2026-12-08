// https://docs.expo.dev/guides/using-eslint/
// Same policy as the web app (web/.oxlintrc.json): the rules of hooks are
// errors; the React Compiler's advice (refs read in render, setState in an
// effect…) is shown as warnings. Animated values kept in refs are idiomatic.
const { defineConfig } = require('eslint/config');
const expoConfig = require('eslint-config-expo/flat');

module.exports = defineConfig([
  expoConfig,
  {
    rules: {
      'react-hooks/rules-of-hooks': 'error',
      'react-hooks/refs': 'warn',
      'react-hooks/set-state-in-effect': 'warn',
      'react-hooks/immutability': 'warn',
      'react-hooks/purity': 'warn',
      'react-hooks/preserve-manual-memoization': 'warn',
    },
  },
  {
    ignores: ['dist/*', 'scripts/*'],
  },
]);
