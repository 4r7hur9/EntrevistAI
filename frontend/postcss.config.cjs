/**
 * Arquivo: postcss.config.cjs
 * Funcao geral: montar pipeline de transformacao de CSS no frontend.
 * Descricao: aplica Tailwind para expansao de utilitarios e Autoprefixer para compatibilidade entre navegadores.
 */
module.exports = {
  plugins: {
    tailwindcss: {},
    autoprefixer: {}
  }
};
