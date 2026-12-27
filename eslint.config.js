import js from '@eslint/js'
import globals from 'globals'
import reactHooks from 'eslint-plugin-react-hooks'
import reactRefresh from 'eslint-plugin-react-refresh'
import tseslint from 'typescript-eslint'
import { globalIgnores } from 'eslint/config'

export default tseslint.config([
  globalIgnores(['dist']),
  {
    files: ['**/*.{ts,tsx}'],
    extends: [
      js.configs.recommended,
      tseslint.configs.recommended,
      reactHooks.configs.flat['recommended-latest'],
      reactRefresh.configs.vite,
    ],
    languageOptions: {
      ecmaVersion: 2020,
      globals: globals.browser,
    },
    rules: {
      // Regras novas do eslint-plugin-react-hooks 7 (React Compiler): avisos por
      // enquanto; o código existente ainda precisa ser adaptado a elas.
      'react-hooks/immutability': 'warn',
      'react-hooks/purity': 'warn',
      'react-hooks/refs': 'warn',
      'react-hooks/set-state-in-effect': 'warn',
      // Convenção do projeto: prefixo `_` marca parâmetro/variável intencionalmente
      // não usado (assinaturas de interface, `import type { X as _Client }` p/
      // navegação, desestruturação para omitir campos).
      '@typescript-eslint/no-unused-vars': ['error', {
        argsIgnorePattern: '^_',
        varsIgnorePattern: '^_',
        caughtErrorsIgnorePattern: '^_',
        destructuredArrayIgnorePattern: '^_',
        ignoreRestSiblings: true,
      }],
    },
  },
  {
    // Páginas exportam metadados junto com o componente (ver framework/routes.ts).
    files: ['app/client/src/pages/**/*.tsx'],
    rules: {
      'react-refresh/only-export-components': ['error', {
        allowConstantExport: true,
        allowExportNames: ['title', 'description', 'nav', 'cache', 'staticParams', 'prerender'],
      }],
    },
  },
  {
    // Entries e server components não passam pelo fast refresh.
    files: ['app/client/src/framework/{entry.*,RscRoot}.tsx'],
    rules: { 'react-refresh/only-export-components': 'off' },
  },
])
