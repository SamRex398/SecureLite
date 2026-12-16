/** @type {import('tailwindcss').Config} */
const token = (name) => `rgb(var(--${name}) / <alpha-value>)`;

export default {
  content: ['./index.html', './src/**/*.{js,jsx}'],
  theme: {
    extend: {
      // Every colour comes from a CSS variable in src/index.css, so light and dark share one set of classes.
      colors: Object.fromEntries(
        ['ground', 'surface', 'sunken', 'ink', 'muted', 'line', 'edge', 'accent', 'accent2', 'accent-ink',
          'critical', 'high', 'medium', 'low', 'info', 'ok'].map((name) => [name, token(name)]),
      ),
      fontFamily: {
        sans: ['"Source Sans 3"', 'system-ui', '"Segoe UI"', 'sans-serif'],
        display: ['Montserrat', '"Source Sans 3"', 'system-ui', 'sans-serif'],
        mono: ['ui-monospace', '"Cascadia Mono"', 'Consolas', 'Menlo', 'monospace'],
      },
      fontSize: {
        xs: ['0.8125rem', { lineHeight: '1.125rem' }],
        sm: ['0.9375rem', { lineHeight: '1.375rem' }],
        base: ['1.0625rem', { lineHeight: '1.6rem' }],
        lg: ['1.1875rem', { lineHeight: '1.6rem' }],
        xl: ['1.5rem', { lineHeight: '1.9rem' }],
        '2xl': ['1.875rem', { lineHeight: '2.2rem' }],
        '3xl': ['2.5rem', { lineHeight: '2.7rem' }],
      },
      screens: { wide: '960px' },
    },
  },
  plugins: [],
};
