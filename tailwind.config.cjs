/** @type {import('tailwindcss').Config} */
module.exports = {
  content: [
    "./app/**/*.{js,ts,jsx,tsx}",
    "./components/**/*.{js,ts,jsx,tsx}",
  ],
  theme: {
    extend: {
      colors: {
        paper: "#f7f8f2",
        surface: "#ffffff",
        ink: "#17231d",
        muted: "#4f5b55",
        line: "#b9c4bc",
        maroon: "#7a1e3a",
        teal: "#14523b",
        forest: "#14523b",
        gold: "#7a4f00",
        golddeep: "#6b4500",
        peach: "#ffebba",
        palegreen: "#dff0dc",
        appvoice: "#e6f0fa",
        indigo: "#154a75",
        blue: "#154a75",
        turmeric: "#ffebba",
        geru: "#7a1e3a",
        lotus: "#7a1e3a",
      },
      fontFamily: {
        sans: ["'Baloo Tammudu 2'", "system-ui", "sans-serif"],
      },
    },
  },
  plugins: [],
};
