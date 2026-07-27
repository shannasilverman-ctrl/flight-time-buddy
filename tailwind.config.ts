import type { Config } from 'tailwindcss';

const hsl = (name: string) => `hsl(var(--${name}) / <alpha-value>)`;

export default {
  darkMode: 'class',
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        background: hsl('background'),
        surface: {
          DEFAULT: hsl('surface'),
          raised: hsl('surface-raised'),
        },
        foreground: hsl('foreground'),
        muted: {
          DEFAULT: hsl('muted'),
          foreground: hsl('muted-foreground'),
        },
        primary: {
          DEFAULT: hsl('primary'),
          foreground: hsl('primary-foreground'),
          soft: hsl('primary-soft'),
        },
        accent: {
          DEFAULT: hsl('accent'),
          foreground: hsl('accent-foreground'),
          soft: hsl('accent-soft'),
          'soft-foreground': hsl('accent-soft-foreground'),
        },
        success: hsl('success'),
        warning: hsl('warning'),
        danger: hsl('danger'),
        border: hsl('border'),
        input: hsl('input'),
        ring: hsl('ring'),
      },
      fontSize: {
        hero: ['clamp(3rem, 14vw, 4.5rem)', { lineHeight: '1', letterSpacing: '-0.03em' }],
      },
      maxWidth: {
        app: '30rem',
      },
    },
  },
  plugins: [],
} satisfies Config;
