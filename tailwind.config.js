/** @type {import('tailwindcss').Config} */
export default {
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  theme: {
    extend: {
      colors: {
        brand: {
          50: '#fbf7ee',
          100: '#f5eddc',
          200: '#ebd9b9',
          500: '#b5492f',
          600: '#9c2f22',
        },
        vuqelio: {
          teal: {
            950: '#01090d',
            900: '#010d12',
            850: '#071a20',
            800: '#03242b',
            700: '#0a3440',
            600: '#073b43',
            500: '#0b4650',
          },
          gold: {
            100: '#fff0a6',
            200: '#ffdf83',
            300: '#ffd36a',
            400: '#ffc94f',
            500: '#f6c45b',
            600: '#f3b33e',
            700: '#e88b1d',
            800: '#d97812',
            900: '#8d4309',
          },
          cream: {
            50: '#fff9df',
            100: '#fff8dc',
            200: '#f5dba7',
            300: '#f4e5c1',
            400: '#e5d9bd',
            500: '#d9d4c3',
            600: '#c8c4b7',
          },
          orange: {
            300: '#ffd15b',
            500: '#ff970d',
            700: '#c65305',
          },
        },
      },
      fontFamily: {
        display: ['"Plus Jakarta Sans"', 'system-ui', '-apple-system', 'BlinkMacSystemFont', '"Segoe UI"', 'Roboto', 'sans-serif'],
        body: ['Inter', 'system-ui', '-apple-system', 'BlinkMacSystemFont', '"Segoe UI"', 'Roboto', 'sans-serif'],
        mono: ['"JetBrains Mono"', 'ui-monospace', 'SFMono-Regular', 'Menlo', 'Monaco', 'Consolas', 'monospace'],
      },
      width: {
        85: '21.25rem',
      },
    },
  },
  plugins: [],
}
