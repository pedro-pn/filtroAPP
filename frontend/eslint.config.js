import js from '@eslint/js';
import globals from 'globals';
import reactHooks from 'eslint-plugin-react-hooks';
import reactRefresh from 'eslint-plugin-react-refresh';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  { ignores: ['node_modules', 'dist', 'build', 'coverage', '.vite', '*.min.js'] },
  {
    extends: [js.configs.recommended, ...tseslint.configs.recommended],
    files: ['src/**/*.{ts,tsx}'],
    languageOptions: {
      ecmaVersion: 2022,
      globals: globals.browser
    },
    plugins: {
      'react-hooks': reactHooks,
      'react-refresh': reactRefresh
    },
    rules: {
      'react-hooks/rules-of-hooks': 'error',
      'react-hooks/exhaustive-deps': 'warn',
      'react-refresh/only-export-components': ['warn', { allowConstantExport: true }],
      // O driver.js (~17 KB gzip) só carrega quando um tour abre: import estático o põe de volta no bundle das páginas.
      '@typescript-eslint/no-restricted-imports': ['error', {
        paths: [{ name: 'driver.js', allowTypeImports: true, message: "Use driver de 'src/utils/driverTour' (carrega o driver.js sob demanda)." }],
        patterns: [{ group: ['driver.js/*'], message: "O CSS do driver.js vem com o tour, por 'src/utils/driverTour'." }]
      }]
    }
  },
  {
    files: ['src/utils/driverTour.ts'],
    rules: { '@typescript-eslint/no-restricted-imports': 'off' }
  }
);
