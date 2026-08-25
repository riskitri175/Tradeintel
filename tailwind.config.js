/** @type {import('tailwindcss').Config} */
export default {
  content: [
    "./index.html",
    "./sidepanel.html",
    "./popup.html",
    "./options.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  darkMode: 'class',
  theme: {
    extend: {
      colors: {
        trade: {
          bg: '#0B0E14',
          card: '#151A23',
          border: '#262F3F',
          surface: '#1B222E',
          accent: '#3B82F6',
          buy: '#10B981',
          'buy-subtle': 'rgba(16, 185, 129, 0.15)',
          sell: '#EF4444',
          'sell-subtle': 'rgba(239, 68, 68, 0.15)',
          gold: '#F59E0B',
          crypto: '#8B5CF6',
          idx: '#3B82F6',
          us: '#06B6D4'
        }
      },
      fontFamily: {
        mono: ['JetBrains Mono', 'Fira Code', 'Courier New', 'monospace']
      }
    },
  },
  plugins: [],
}
