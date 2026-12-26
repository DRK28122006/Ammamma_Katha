/** @type {import('tailwindcss').Config} */
module.exports = {
  content: [
    "./app/**/*.{js,ts,jsx,tsx}",
    "./components/**/*.{js,ts,jsx,tsx}",
  ],
  theme: {
    extend: {
      colors: {
        paper: "#FFF6E3",
        surface: "#FFFDF6",
        ink: "#2E2118",
        muted: "#6B5546",
        line: "#EAD9BE",
        maroon: "#7B2D26",
        teal: "#146B66",
        turmeric: "#E9A13B",
        indigo: "#2F4B7C",
        geru: "#B5442C",
        lotus: "#C65D7B",
      },
      fontFamily: {
        sans: ["'Hind Guntur'", "system-ui", "sans-serif"],
      },
    },
  },
  plugins: [],
};
