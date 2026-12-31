/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './app.html', './src/**/*.js'],
  theme: {
    extend: {
      colors: {
        paper: '#F0EDE6',
        ink: '#1A1A1A',
        terracotta: '#B85C38',
        ceiba: '#3A5A40',
        niebla: '#D8D3C8',
      },
      fontFamily: {
        sans: ['Inter', 'Helvetica Neue', 'Arial', 'sans-serif'],
        serif: ['"Crimson Text"', 'Garamond', 'Georgia', 'serif'],
      },
    },
  },
  plugins: [],
};
