/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        bg: { DEFAULT: '#0B0F19', panel: '#121826', raised: '#1A2233' },
        royal: { DEFAULT: '#3B5BFF', dark: '#2A41C9' },
        play: '#22C55E',
        bluff: '#EF4444',
        pass: '#F59E0B',
        gold: '#F5C518',
        loser: '#F87171',
      },
      fontFamily: { sans: ['Inter', 'system-ui', 'sans-serif'] },
      boxShadow: { glow: '0 0 0 3px rgba(59,91,255,0.45), 0 0 24px rgba(59,91,255,0.35)' },
      keyframes: {
        pulseGlow: { '0%,100%': { opacity: 1 }, '50%': { opacity: 0.55 } },
        floatUp: { '0%': { transform: 'translateY(0)', opacity: 1 }, '100%': { transform: 'translateY(-80px)', opacity: 0 } },
      },
      animation: {
        pulseGlow: 'pulseGlow 1.4s ease-in-out infinite',
        floatUp: 'floatUp 2.2s ease-out forwards',
      },
    },
  },
  plugins: [],
};
