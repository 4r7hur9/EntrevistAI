/**
 * Arquivo: ParticlesBackground.tsx
 * Funcao geral: renderizar o fundo animado com tsParticles no frontend.
 * Descricao: inicializa o engine uma unica vez, aplica configuracao suave e falha sem quebrar a tela.
 */
import { useEffect, useMemo, useState } from "react";
import type { ISourceOptions } from "@tsparticles/engine";
import Particles, { initParticlesEngine } from "@tsparticles/react";
import { loadSlim } from "@tsparticles/slim";

const PARTICLES_ID = "tsparticles-bg";

// Define opcoes visuais com baixa interferencia para preservar foco no conteudo do chat.
const PARTICLES_OPTIONS: ISourceOptions = {
  fullScreen: {
    enable: false
  },
  fpsLimit: 60,
  detectRetina: true,
  interactivity: {
    detectsOn: "window",
    events: {
      onHover: {
        enable: true,
        mode: "repulse"
      },
      onClick: {
        enable: true,
        mode: "push"
      },
      resize: {
        enable: true
      }
    },
    modes: {
      repulse: {
        distance: 110,
        duration: 0.3
      },
      push: {
        quantity: 2
      }
    }
  },
  particles: {
    color: {
      value: ["#38bdf8", "#22d3ee", "#7dd3fc"]
    },
    links: {
      enable: true,
      distance: 130,
      color: "#334155",
      opacity: 0.2,
      width: 1
    },
    move: {
      enable: true,
      speed: 1.2,
      direction: "none",
      outModes: {
        default: "out"
      },
      random: false,
      straight: false
    },
    number: {
      density: {
        enable: true,
        width: 1920,
        height: 1080
      },
      value: 72
    },
    opacity: {
      value: {
        min: 0.16,
        max: 0.42
      }
    },
    shape: {
      type: "circle"
    },
    size: {
      value: {
        min: 1,
        max: 2.5
      }
    }
  }
};

// Inicializa o engine do tsParticles e renderiza o canvas de fundo quando pronto.
export function ParticlesBackground() {
  const [isEngineReady, setIsEngineReady] = useState(false);
  const options = useMemo<ISourceOptions>(() => PARTICLES_OPTIONS, []);

  useEffect(() => {
    let isActive = true;

    void initParticlesEngine(async (engine) => {
      await loadSlim(engine);
    })
      .then(() => {
        if (isActive) {
          setIsEngineReady(true);
        }
      })
      .catch((error: unknown) => {
        console.warn("[ParticlesBackground] Falha ao inicializar tsParticles.", error);
      });

    return () => {
      isActive = false;
    };
  }, []);

  if (!isEngineReady) {
    return null;
  }

  return (
    <Particles
      id={PARTICLES_ID}
      options={options}
      className="pointer-events-none fixed inset-0 z-0"
    />
  );
}
