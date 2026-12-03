const path = require('node:path');

// Basil design tokens. Native-app restraint: the platform's own system font, neutral greys,
// hairline borders, a single blue for actions and selection, and colour elsewhere only when it
// carries meaning (severity, bed state).
const SYSTEM = ['-apple-system', 'BlinkMacSystemFont', '"SF Pro Text"', '"Segoe UI Variable Text"', '"Segoe UI"', 'Inter', 'Roboto', '"Helvetica Neue"', 'Arial', 'sans-serif'];
const SYSTEM_DISPLAY = ['-apple-system', 'BlinkMacSystemFont', '"SF Pro Display"', '"Segoe UI Variable Display"', '"Segoe UI"', 'Inter', 'Roboto', '"Helvetica Neue"', 'Arial', 'sans-serif'];

module.exports = {
  content: [path.join(__dirname, 'index.html'), path.join(__dirname, 'src/**/*.{js,jsx}')],
  safelist: ['bg-bed-occupied', 'bg-bed-vacant', 'bg-bed-cleaning', 'bg-bed-blocked'],
  theme: {
    extend: {
      fontFamily: { sans: SYSTEM, display: SYSTEM_DISPLAY },
      colors: {
        // brand: one accent blue (600) with its tints; 50 is the neutral surface grey.
        brand: { 950: '#1D1D1F', 900: '#1D1D1F', 800: '#3A3A3C', 700: '#0062C4', 600: '#0071E3', 300: '#7FB4F2', 200: '#CCE0F8', 100: '#E8F1FC', 50: '#F5F5F7' },
        ink: { DEFAULT: '#1D1D1F', soft: '#6E6E73', faint: '#8E8E93', line: '#E3E3E8' },
        sev: { critical: '#D70015', high: '#B25000', highDot: '#FF9F0A', medium: '#0071E3', ok: '#1F7A36', info: '#6E6E73' },
        bed: { occupied: '#4C8BE0', vacant: '#E5E5EA', cleaning: '#FFB340', blocked: '#AEAEB2' },
        surface: { app: '#FBFBFD', side: '#F2F2F5', hover: '#F5F5F7', sel: '#E8E8ED' },
      },
      borderRadius: { card: '10px', xl: '10px', '2xl': '12px' },
      boxShadow: {
        card: '0 0 0 0 transparent',
        pop: '0 10px 30px rgba(0,0,0,0.12), 0 0 0 0.5px rgba(0,0,0,0.10)',
        sel: '0 0.5px 1.5px rgba(0,0,0,0.12), 0 0 0 0.5px rgba(0,0,0,0.05)',
      },
    },
  },
  plugins: [],
};
