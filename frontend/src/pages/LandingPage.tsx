/**
 * Arquivo: LandingPage.tsx
 * Funcao geral: apresentar o projeto EntrevistIA e converter usuarios para o chat.
 * Descricao: contem secoes curtas de proposta de valor, historia, conexao com Geracao Tech e patrocinadores.
 */
import { Link } from "react-router-dom";
import { ParticlesBackground } from "../components/ParticlesBackground";

interface StepItem {
  title: string;
  description: string;
}

interface TimelineItem {
  label: string;
  detail: string;
}

interface SponsorItem {
  name: string;
  logoSrc: string;
  alt: string;
}

const HOW_IT_WORKS_STEPS: StepItem[] = [
  {
    title: "1. Escolha o contexto",
    description:
      "Defina a profissao ou area que voce quer simular para receber perguntas alinhadas ao seu objetivo."
  },
  {
    title: "2. Treine no chat",
    description:
      "Converse com o entrevistador virtual em tempo real e pratique respostas para cenarios tecnicos e comportamentais."
  },
  {
    title: "3. Evolua sua comunicacao",
    description:
      "Receba feedback de soft skills e ajuste postura, clareza e confianca antes da entrevista real."
  }
];

const GERACAO_TECH_TIMELINE: TimelineItem[] = [
  {
    label: "2024-2025",
    detail: "O projeto somou 2.799 formandos em tecnologia no Ceara."
  },
  {
    label: "3a edicao",
    detail: "A edicao atual ampliou o foco em empregabilidade, IA e aplicacao pratica."
  },
  {
    label: "1.700 vagas",
    detail: "A nova turma foi aberta com 1.700 vagas gratuitas em trilhas estrategicas."
  }
];

const SPONSORS: SponsorItem[] = [
  {
    name: "IEL Ceara",
    logoSrc: "/sponsors/iel.png",
    alt: "Logo do Instituto Euvaldo Lodi, IEL Ceara"
  },
  {
    name: "ADECE",
    logoSrc: "/sponsors/adece.png",
    alt: "Logo da Agencia de Desenvolvimento do Estado do Ceara, ADECE"
  },
  {
    name: "FIEC",
    logoSrc: "/sponsors/fiec.png",
    alt: "Logo da Federacao das Industrias do Estado do Ceara, FIEC"
  },
  {
    name: "Governo do Ceara",
    logoSrc: "/sponsors/governo-ce.png",
    alt: "Logo oficial do Governo do Estado do Ceara"
  }
];

function CtaLink({
  to,
  label,
  variant = "primary"
}: {
  to: string;
  label: string;
  variant?: "primary" | "secondary";
}) {
  const className =
    variant === "primary"
      ? "inline-flex items-center justify-center rounded-xl bg-gradient-to-r from-app-accent to-app-highlight px-5 py-3 text-sm font-semibold text-slate-950 transition hover:brightness-110"
      : "inline-flex items-center justify-center rounded-xl border border-app-border bg-slate-900/70 px-5 py-3 text-sm font-semibold text-slate-100 transition hover:border-app-accent hover:text-cyan-200";

  return (
    <Link to={to} className={className}>
      {label}
    </Link>
  );
}

// Organiza a experiencia de entrada do produto antes do usuario iniciar o simulador.
export function LandingPage() {
  return (
    <div className="relative min-h-screen overflow-x-hidden bg-app-bg text-slate-100">
      <ParticlesBackground />
      <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_10%_10%,rgba(56,189,248,0.2),transparent_34%),radial-gradient(circle_at_85%_0%,rgba(34,211,238,0.18),transparent_40%),linear-gradient(180deg,#020617_0%,#020617_45%,#020b1d_100%)]" />
      <div className="pointer-events-none absolute -left-16 top-16 h-40 w-40 rounded-full bg-app-highlight/20 blur-3xl sm:h-56 sm:w-56" />
      <div className="pointer-events-none absolute -right-20 top-24 h-52 w-52 rounded-full bg-app-accent/20 blur-3xl sm:h-72 sm:w-72" />

      <main className="relative z-10 mx-auto flex w-full max-w-6xl flex-col gap-6 px-3 pb-16 pt-4 sm:gap-8 sm:px-6 sm:pt-8 lg:px-8">
        <header className="flex items-center justify-between rounded-2xl border border-app-border/80 bg-slate-950/55 px-4 py-3 backdrop-blur-md sm:px-6">
          <div className="flex min-w-0 items-center gap-2">
            <span className="h-2.5 w-2.5 rounded-full bg-app-highlight shadow-[0_0_18px_rgba(34,211,238,0.75)]" />
            <span className="truncate font-display text-[0.92rem] tracking-[0.12em] text-slate-100 sm:text-base">
              ENTREVISTAI
            </span>
          </div>
          <p className="text-[0.66rem] font-semibold uppercase tracking-[0.14em] text-slate-300 sm:text-[0.72rem]">
            Projeto autoral - Geracao Tech 3.0
          </p>
        </header>

        <section className="rounded-3xl border border-app-border bg-app-panel/65 p-4 shadow-[0_24px_52px_rgba(2,6,23,0.5)] backdrop-blur-md sm:p-8">
          <p className="text-[0.63rem] font-semibold uppercase tracking-[0.28em] text-cyan-200/90 sm:text-[0.68rem]">
            Simulador de entrevistas com IA
          </p>
          <h1 className="mt-3 max-w-4xl font-display text-[clamp(1.85rem,7.8vw,3.5rem)] leading-[1.05] tracking-[0.01em] text-slate-50">
            Treine entrevistas reais, refine suas soft skills e chegue mais preparado para o
            mercado.
          </h1>
          <p className="mt-4 max-w-3xl text-sm leading-relaxed text-slate-200 sm:text-base">
            O EntrevistIA transforma pratica em evolucao: voce responde em um chat realista e
            recebe direcionamento para melhorar clareza, postura e argumentacao.
          </p>
          <div className="mt-5 flex flex-col gap-3 sm:mt-6 sm:flex-row">
            <CtaLink to="/chat" label="Iniciar Minha Simulacao Agora" />
            <CtaLink to="/chat" label="Treinar Rapido em 2 Minutos" variant="secondary" />
          </div>
        </section>

        <section className="rounded-3xl border border-app-border bg-app-panel/55 p-4 backdrop-blur-md sm:p-7">
          <h2 className="text-xl font-semibold text-slate-100 sm:text-2xl">Como funciona</h2>
          <div className="mt-4 grid gap-3 sm:mt-5 sm:grid-cols-3 sm:gap-4">
            {HOW_IT_WORKS_STEPS.map((step) => (
              <article
                key={step.title}
                className="rounded-2xl border border-app-border/80 bg-slate-950/55 p-4 shadow-[0_10px_24px_rgba(2,6,23,0.42)]"
              >
                <h3 className="text-sm font-semibold text-cyan-200">{step.title}</h3>
                <p className="mt-2 text-sm leading-relaxed text-slate-200">{step.description}</p>
              </article>
            ))}
          </div>
        </section>

        <section className="rounded-3xl border border-app-border bg-app-panel/55 p-4 backdrop-blur-md sm:p-7">
          <h2 className="text-xl font-semibold text-slate-100 sm:text-2xl">Historia do sistema</h2>
          <p className="mt-3 text-sm leading-relaxed text-slate-200 sm:text-base">
            Eu sou aluno da Geracao Tech 3.0 e este projeto nasceu de um trabalho pratico durante
            a formacao. Enquanto estudava IA e soft skills para programadores, senti falta de uma
            ferramenta simples para praticar entrevistas com mais frequencia.
          </p>
          <p className="mt-3 text-sm leading-relaxed text-slate-300 sm:text-base">
            O EntrevistIA foi criado como projeto autoral independente, inspirado pelo que aprendi
            no programa, para ajudar outros estudantes a ganharem confianca antes de processos
            seletivos reais.
          </p>
        </section>

        <section className="rounded-3xl border border-app-border bg-app-panel/55 p-4 backdrop-blur-md sm:p-7">
          <h2 className="text-xl font-semibold text-slate-100 sm:text-2xl">
            Conexao com o Geracao Tech
          </h2>
          <p className="mt-3 text-sm leading-relaxed text-slate-200 sm:text-base">
            O programa se consolidou como ponte para empregabilidade em tecnologia no Ceara, com
            foco crescente em inteligencia artificial, habilidades comportamentais e pratica de
            mercado.
          </p>
          <div className="mt-5 grid gap-3 sm:grid-cols-3 sm:gap-4">
            {GERACAO_TECH_TIMELINE.map((item) => (
              <article
                key={item.label}
                className="rounded-2xl border border-app-border/80 bg-slate-950/55 p-4"
              >
                <p className="text-sm font-semibold uppercase tracking-[0.14em] text-cyan-200">
                  {item.label}
                </p>
                <p className="mt-2 text-sm leading-relaxed text-slate-200">{item.detail}</p>
              </article>
            ))}
          </div>
        </section>

        <section className="rounded-3xl border border-app-border bg-app-panel/55 p-4 backdrop-blur-md sm:p-7">
          <h2 className="text-xl font-semibold text-slate-100 sm:text-2xl">
            Realizacao e patrocinadores
          </h2>
          <p className="mt-3 text-sm leading-relaxed text-slate-200 sm:text-base">
            Referencias oficiais do ecossistema que inspirou este projeto:
          </p>
          <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-4 sm:gap-4">
            {SPONSORS.map((sponsor) => (
              <article
                key={sponsor.name}
                className="flex min-h-[92px] items-center justify-center rounded-2xl border border-app-border/80 bg-slate-950/60 p-3"
              >
                <img src={sponsor.logoSrc} alt={sponsor.alt} className="max-h-12 w-auto object-contain" />
              </article>
            ))}
          </div>
          <div className="mt-6 flex flex-col items-start gap-3 sm:flex-row sm:items-center sm:justify-between">
            <p className="max-w-2xl text-xs leading-relaxed text-slate-400">
              Projeto autoral inspirado no Geracao Tech 3.0. Nao representa comunicacao oficial do
              programa.
            </p>
            <CtaLink to="/chat" label="Quero Treinar Minha Entrevista" />
          </div>
        </section>
      </main>
    </div>
  );
}
