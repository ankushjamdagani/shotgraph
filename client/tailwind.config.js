/**
 * A theme colour held in a CSS variable. Tailwind cannot add transparency to a plain `var(--x)`: `bg-surface/90` would
 * produce no CSS and no error. With a modifier this mixes in the transparency, on top of any the variable already has.
 * Without one, Tailwind passes its own `var(--tw-…-opacity)`, and the colour is used as it is.
 */
const themeColor =
  (variable) =>
  ({ opacityValue } = {}) =>
    opacityValue === undefined || String(opacityValue).startsWith('var(--tw-')
      ? `var(${variable})`
      : `color-mix(in srgb, var(${variable}) calc(${opacityValue} * 100%), transparent)`;

/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  darkMode: 'class',
  theme: {
    extend: {
      spacing: {
        'control-sm': 'var(--control-sm)',
        control: 'var(--control)',
        'control-lg': 'var(--control-lg)',
        thumbnail: 'var(--thumbnail-height)',
      },
      opacity: {
        12: '0.12',
      },
      transitionDuration: {
        fast: 'var(--duration-fast)',
        normal: 'var(--duration-normal)',
      },
      transitionTimingFunction: { studio: 'var(--ease-out)' },
      boxShadow: {
        dialog: 'var(--shadow-dialog)',
        preview: 'var(--shadow-preview)',
        'inset-panel': 'inset 0 8px 12px -12px rgba(0,0,0,.4)',
      },
      keyframes: {
        enter: { from: { opacity: '.3' }, to: { opacity: '1' } },
        'copy-arrive': {
          from: { opacity: '0', transform: 'scale(.82)' },
          to: { opacity: '1', transform: 'scale(1)' },
        },
        'row-arrive': {
          from: { opacity: '0', transform: 'scale(.96)' },
          to: { opacity: '1', transform: 'scale(1)' },
        },
        'indicator-life': {
          '0%': { opacity: '0', transform: 'scale(.5)' },
          '8%,80%': { opacity: '1', transform: 'scale(1)' },
          '100%': { opacity: '0' },
        },
        'indicator-ring': {
          from: { opacity: '.6', transform: 'scale(.5)' },
          to: { opacity: '0', transform: 'scale(1.8)' },
        },
      },
      animation: {
        enter: 'enter 160ms ease-out',
        'copy-arrive': 'copy-arrive 520ms var(--ease-out)',
        'row-arrive': 'row-arrive 340ms var(--ease-out)',
        'indicator-life': 'indicator-life 6s ease-out both',
        'indicator-ring': 'indicator-ring 1.2s ease-out 3',
      },
      // The writing sections' sizes, by what the text is (DESIGN.md). Interface text is `sm`, small text is `xs`.
      fontSize: {
        film: ['clamp(32px, 5cqi, 48px)', '1.08'],
        section: ['28px', '1.25'],
        heading: ['20px', '1.375'],
        writing: ['17px', '1.6'],
      },
      fontFamily: {
        sans: [
          '"Plus Jakarta Sans"',
          'system-ui',
          '-apple-system',
          'BlinkMacSystemFont',
          '"Segoe UI"',
          'Roboto',
          'Helvetica',
          'Arial',
          'sans-serif',
        ],
        screenplay: ['"Courier Prime"', '"Courier New"', 'Courier', 'monospace'],
        mono: [
          '"JetBrains Mono"',
          'ui-monospace',
          'SFMono-Regular',
          'Menlo',
          'Monaco',
          'Consolas',
          '"Liberation Mono"',
          '"Courier New"',
          'monospace',
        ],
      },
      borderRadius: {
        none: '0px',
        sm: '2px',
        DEFAULT: '4px',
        md: 'var(--radius-control)',
        thumbnail: 'var(--radius-thumbnail)',
        dialog: 'var(--radius-dialog)',
        lg: '8px',
        xl: '8px',
        '2xl': '10px',
        '3xl': '12px',
        full: '9999px',
      },
      colors: {
        danger: 'rgb(var(--danger-rgb) / <alpha-value>)',
        'danger-hover': themeColor('--danger-hover'),
        'danger-solid': themeColor('--danger-solid'),
        warning: 'rgb(var(--warning-rgb) / <alpha-value>)',
        success: 'rgb(var(--success-rgb) / <alpha-value>)',
        notification: themeColor('--notification'),
        'row-hover': themeColor('--row-hover'),
        'text-secondary': themeColor('--text-secondary'),
        app: themeColor('--bg-app'),
        // The ground that fields, viewports and full-screen views sit on: the same colour as the app.
        canvas: themeColor('--bg-app'),
        surface: themeColor('--bg-surface'),
        card: themeColor('--bg-card'),
        hover: themeColor('--bg-hover'),
        subtle: themeColor('--border-subtle'),
        control: themeColor('--border-control'),
        focus: themeColor('--border-focus'),
        'border-subtle': themeColor('--border-subtle'),
        'border-focus': themeColor('--border-focus'),
        'text-primary': themeColor('--text-primary'),
        'text-muted': themeColor('--text-muted'),
        'accent-primary': themeColor('--accent-primary'),
        'dot-color': themeColor('--dot-color'),
      },
    },
  },
  plugins: [
    // A phone, however it is held (`usePhone.ts`). `max-sm:` lets go of one that is turned on its side.
    ({ addVariant }) => addVariant('phone', ':root[data-phone] &'),
    ],
};
