/**
 * Arquivo: tailwind.config.cjs
 * Funcao geral: definir tema e escopo de geracao de classes do Tailwind.
 * Descricao: registra fontes, paleta de cores da marca e caminhos analisados pelo compilador CSS.
 */
/** @type {import('tailwindcss').Config} */
module.exports = {
  content: ["./index.html", "./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      fontFamily: {
        sans: ["Sora", "Segoe UI", "Arial", "sans-serif"],
        display: ["Orbitron", "Sora", "Segoe UI", "Arial", "sans-serif"]
      },
      colors: {
        app: {
          bg: "#020617",
          panel: "#0b1220",
          border: "#1e293b",
          user: "#1e293b",
          assistant: "#0f172a",
          accent: "#38bdf8",
          highlight: "#22d3ee"
        }
      }
    }
  },
  plugins: []
};
