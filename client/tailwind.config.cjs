const path = require('node:path');
module.exports = {
  content: [path.join(__dirname, 'index.html'), path.join(__dirname, 'src/**/*.{js,jsx}')],
  safelist: ['bg-bed-occupied', 'bg-bed-vacant', 'bg-bed-cleaning', 'bg-bed-blocked'],
  theme: {
    extend: {
      fontFamily: { sans: ['"IBM Plex Sans"', 'system-ui', 'sans-serif'] },
      colors: {
        basil: { 950: '#0F2A1F', 900: '#173B2D', 800: '#1F4D3A', 700: '#2A6249', 600: '#3B7D5E', 300: '#9CC7AE', 100: '#E3EFE7', 50: '#F4F7F5' },
        ink: { DEFAULT: '#1B2622', soft: '#4A5853', faint: '#7C8A85', line: '#DCE3DF' },
        sev: { critical: '#C2372F', high: '#C9801A', medium: '#3A67A8', ok: '#2F8A5B', info: '#6B7A75' },
        bed: { occupied: '#2A6249', vacant: '#D7E4DC', cleaning: '#E0A43A', blocked: '#9AA5A1' },
      },
    },
  },
  plugins: [],
};
