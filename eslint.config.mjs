import next from 'eslint-config-next/core-web-vitals';
import nextTs from 'eslint-config-next/typescript';

const config = [
  { ignores: ['.next/**', 'out/**', 'node_modules/**', '.claude/**', 'next-env.d.ts', 'coverage/**'] },
  ...next,
  ...nextTs,
  { rules: { '@typescript-eslint/no-explicit-any': 'error' } },
];

export default config;
