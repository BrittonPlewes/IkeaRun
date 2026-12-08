import js from '@eslint/js';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  { ignores: ['dist', 'node_modules'] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    // Game logic must run without three.js (see CLAUDE.md).
    files: ['src/sim/**/*.ts', 'src/level/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            { group: ['three', 'three/*'], message: 'Simulation code must not depend on three.js.' },
            { group: ['**/render/**', '**/ui/**', '**/input/**'], message: 'Simulation code must not depend on presentation layers.' },
          ],
        },
      ],
      'no-restricted-globals': ['error', 'window', 'document', 'performance'],
    },
  },
);
