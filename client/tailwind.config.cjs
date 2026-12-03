const path = require('node:path');
module.exports = {
  content: [path.join(__dirname, 'index.html'), path.join(__dirname, 'src/**/*.{js,jsx}')],
  safelist: ['bg-bed-occupied', 'bg-bed-vacant', 'bg-bed-cleaning', 'bg-bed-blocked'],
  theme: {
    extend: {
      fontFamily: {
        sans: ['Inter', 'system-ui', 'sans-serif'],
        display: ['"Space Grotesk"', 'Inter', 'system-ui', 'sans-serif'],
      },
      colors: {
        // Navy and blue: navy #0B1B3F for structure, blue #2563EB for actions, cyan #7DD3FC accent.
        brand: { 950: '#071330', 900: '#0B1B3F', 800: '#13285A', 700: '#1D4ED8', 600: '#2563EB', 300: '#7DD3FC', 200: '#BFD3F6', 100: '#DCE8FB', 50: '#EEF3FB' },
        ink: { DEFAULT: '#0B1B3F', soft: '#475C7A', faint: '#62748F', line: '#D5E2F5' },
        sev: { critical: '#DC2626', high: '#B45309', highDot: '#F59E0B', medium: '#2563EB', ok: '#1B7F4B', info: '#62748F' },
        bed: { occupied: '#1D4ED8', vacant: '#DCE8FB', cleaning: '#F59E0B', blocked: '#94A3B8' },
      },
      borderRadius: { card: '16px' },
      boxShadow: { card: '0 1px 2px rgba(11,27,63,0.04), 0 4px 16px rgba(11,27,63,0.05)', pop: '0 12px 32px rgba(11,27,63,0.16)' },
    },
  },
  plugins: [],
};
