import { ArrowRight, BrainCircuit, CalendarRange, ClipboardList, HeartHandshake, ShieldCheck, Sparkles, Waves, type LucideIcon } from "lucide-react";
import { useEffect, type CSSProperties, type ReactNode } from "react";
import { useNavigate } from "react-router-dom";
import { useLanguage, useLocalizedCopy } from "../i18n";
import { applySeoMetadata } from "../lib/seo";

import "../styles/aura.css";
import "../styles/editorial.css";

type InfoCard = {
  title: string;
  description: string;
};

type StepCard = {
  title: string;
  description: string;
  eyebrow: string;
};

type FeatureCard = {
  title: string;
  description: string;
  icon: LucideIcon;
};

type ScreenshotCard = {
  title: string;
  description: string;
  src: string;
  imageTransform?: string;
};

/**
 * Cores da marca. Separadas de BRAND porque a logo NÃO acompanhou a virada da
 * identidade para verde — ela mantém a paleta original de propósito.
 * Não repintar: varreduras de cor devem pular este bloco.
 */
const LOGO = {
  nectarine: "#F4A896",
  nectarineLight: "#FDE8E3",
  menthe: "#B8D9C8",
  lagune: "#8FB8C4",
  rosa: "#F0C4D4",
} as const;

const BRAND = {
  nectarine: "#8FC0A4",
  nectarineLight: "#E4F0E9",
  menthe: "#B8D9C8",
  lagune: "#8FB8C4",
  pecheSoft: "#EAF4EE",
  lavender: "#D4C4E0",
  rosa: "#C4E0D2",
  textWarm: "#4A5A50",
  textSoft: "#77877E",
  bgLight: "#FDF9F5",
  bgDark: "#141211",
} as const;

const AIRIA_SERIF = "'Playfair Display', Georgia, serif";

const audienceCards: InfoCard[] = [
  {
    title: "Seu humor e sua energia são a frequência que você apresenta pro mundo",
    description:
      "Humor e energia altos, você vibrando na alegria, campo alto: hora de criar, decidir e manifestar. Caindo, é queda energética: hora de aliviar, não de forçar. O algoritmo lê check-in, sono e sinais do corpo e aprende seu padrão individual em 7 a 14 dias, sem comparar você com a média de ninguém.",
  },
  {
    title: "Manifestação não é pensar positivo. É estado",
    description:
      "Manifestação sempre foi sobre estado: frequência, vibração, campo. A tecnologia não manifesta por você — ela mede e traduz o seu estado, como um termômetro mostra a febre sem curar. Quem manifesta continua sendo você, vendo a própria frequência antes de cair.",
  },
  {
    title: "A queda energética aparece antes de você cair",
    description:
      "O algoritmo apresenta quando seu humor e sua energia estão caindo, e a IA traduz isso em direcionamento: o que aliviar ou adiar na baixa, o que aproveitar no flow. Dia o menos pesado possível, sem se forçar contra o próprio estado.",
  },
  {
    title: "Seu padrão, só seu",
    description:
      "Baseline individual, histórico de flow e de quedas, padrões recorrentes. Funciona também para quem vive TDAH, perimenopausa, menopausa ou oscilações — como contexto, sem virar rótulo nem promessa de tratamento.",
  },
];

const flowSteps: StepCard[] = [
  {
    eyebrow: "01",
    title: "Check-in de menos de um minuto",
    description:
      "Você registra humor e energia, e o app lê sono, passos e frequência cardíaca do celular ou relógio, com a sua permissão. É o dado mínimo para ler o seu estado real.",
  },
  {
    eyebrow: "02",
    title: "O algoritmo lê o seu estado",
    description:
      "O State Engine cruza baseline individual de 7 a 14 dias, variação, sono e tendência para mostrar se você está em flow ou entrando em queda energética — sem média genérica.",
  },
  {
    eyebrow: "03",
    title: "A IA traduz e direciona o dia",
    description:
      "A IA só traduz os dados em direção prática: no estado alto, janela de criar, produzir, decidir e manifestar; na baixa, o que aliviar ou adiar. Tudo é energia — a Airia lê a sua.",
  },
];

const features: FeatureCard[] = [
  {
    icon: Waves,
    title: "Flow e queda energética, visíveis",
    description:
      "O app mostra seu estado em fases — de voo alto e fluxo a desaceleração, pausa e turbulência — para você agir a partir dele, não contra ele.",
  },
  {
    icon: CalendarRange,
    title: "Intenções que viram a próxima ação",
    description:
      "Você diz onde quer chegar e a Airia quebra em passos pequenos, na ordem. A tela mostra só o próximo — e cada um concluído tem recompensa.",
  },
  {
    icon: BrainCircuit,
    title: "IA que traduz, não que decide por você",
    description:
      "O algoritmo lê os dados; a IA traduz em linguagem clara e direcionamento do dia. Quem manifesta continua sendo você.",
  },
  {
    icon: HeartHandshake,
    title: "Diário que vira check-in e objetivo",
    description:
      "Conte como foi o dia do seu jeito. A Airia propõe registrar o estado, percebe uma intenção e propõe montar como objetivo — sempre perguntando antes.",
  },
  {
    icon: ClipboardList,
    title: "Histórico do seu estado ao longo do tempo",
    description:
      "Gráficos e previsões mostram humor e energia juntos, com baseline individual e alertas de queda baseados nos seus próprios dados.",
  },
];

const screenshots: ScreenshotCard[] = [
  {
    title: "Home com leitura do dia",
    description: "Abertura com seu estado atual: flow ou queda energética, e o direcionamento do dia.",
    src: "/screenshots/home-page.png",
  },
  {
    title: "Check-in rápido e tátil",
    description: "Fluxo simples para registrar humor e energia sem fricção desnecessária.",
    src: "/screenshots/checkin-page.png",
  },
  {
    title: "Insights e padrões",
    description: "Visualizações para perceber flow, quedas e o seu padrão individual.",
    src: "/screenshots/insights-page.png",
  },
  {
    title: "Airia: estado, flow e direcionamento",
    description: "Uma conversa que traduz seu estado em direção prática para o dia.",
    src: "/screenshots/aura-page.png",
  },
];

const testimonials = [
  {
    name: "Mariana G.",
    role: "Designer",
    content: "A Airia é o primeiro app que não me faz sentir culpado por mudar o plano quando minha energia cai. Ele quebra o objetivo em passos do tamanho do meu dia.",
  },
  {
    name: "Ricardo S.",
    role: "Empreendedor",
    content: "Perceber o sinal de exaustão 3 dias antes de acontecer mudou meu jogo. Menos 'apagões', mais clareza sobre meus limites.",
  },
  {
    name: "Julia W.",
    role: "Escritora",
    content: "Não é só um tracker genérico: ver meu estado e minha janela de flow muda como eu organizo o dia e onde coloco minha intenção.",
  },
];

const faqs = [
  {
    question: "Meus dados estão seguros?",
    answer: "Seus registros são privados e servem para ler o seu estado e direcionar o seu dia. Não vendemos dados nem usamos para treinar modelos públicos.",
  },
  {
    question: "Manifestação com algoritmo? Isso combina?",
    answer: "Combina porque manifestação é estado: frequência, vibração, campo. Seu humor e sua energia são a frequência que você apresenta pro mundo. A tecnologia não manifesta por você — ela mede e traduz esse estado, como um termômetro mostra a febre sem curar.",
  },
  {
    question: "Quanto custa?",
    answer: "14 dias grátis, o tempo de o app aprender o seu padrão individual. Depois, R$ 29,90 por mês ou R$ 199 por ano, sem hardware: usa o celular e o relógio que você já tem.",
  },
];

const heroHighlights = [
  "Veja sua janela de flow: hora de criar, decidir e manifestar",
  "Perceba a queda energética antes de cair de vez",
  "Receba o direcionamento do dia a partir do seu estado real",
];

const audienceCardsEn: InfoCard[] = [
  { title: "Your mood and energy are the frequency you present to the world", description: "High mood and energy mean flow: time to create, decide, and manifest. When they drop, it is an energy drop: time to ease off, not force it. The algorithm reads your check-in, sleep, and body signals and learns your personal pattern in 7 to 14 days, without comparing you to anyone else's average." },
  { title: "Manifestation is not positive thinking. It is state", description: "Manifestation has always been about state: frequency, vibration, field. Technology does not manifest for you — it measures and translates your state, like a thermometer shows a fever without curing it. You still manifest, seeing your own frequency before you drop." },
  { title: "The energy drop shows up before you crash", description: "The algorithm shows when your mood and energy are dropping, and AI translates that into direction: what to ease off or postpone when low, what to use in flow. The lightest possible day, without forcing yourself against your own state." },
  { title: "Your pattern, yours alone", description: "A personal baseline, a history of flow and drops, recurring patterns. It also works for people living with ADHD, perimenopause, menopause, or fluctuations — as context, never as a label or a treatment promise." },
];

const flowStepsEn: StepCard[] = [
  { eyebrow: "01", title: "A check-in under one minute", description: "Record mood and energy, and the app reads sleep, steps, and heart rate from your phone or watch, with your permission. That is the minimum data needed to read your real state." },
  { eyebrow: "02", title: "The algorithm reads your state", description: "The State Engine combines your 7-to-14-day personal baseline, variation, sleep, and trend to show whether you are in flow or entering an energy drop — no generic average." },
  { eyebrow: "03", title: "AI translates and directs the day", description: "AI only translates the data into practical direction: in a high state, a window to create, produce, decide, and manifest; when low, what to ease off or postpone. Everything is energy — Airia reads yours." },
];

const featuresEn: Array<Omit<FeatureCard, "icon">> = [
  { title: "Flow and energy drops, made visible", description: "See your state in phases — from high flight and flow to slowdown, pause, and turbulence — so you act from it, not against it." },
  { title: "Intentions that become the next action", description: "You say where you want to get to and Airia breaks it into small steps, in order. The screen shows only the next one — and every step completed earns a reward." },
  { title: "AI that translates, not decides for you", description: "The algorithm reads the data; AI translates it into clear language and direction for the day. You are still the one who manifests." },
  { title: "A journal that becomes a check-in and a goal", description: "Tell it how the day went in your own words. Airia offers to log your state, spots an intention and offers to build it into a goal — always asking first." },
  { title: "Your state history over time", description: "Charts and forecasts show mood and energy together, with a personal baseline and drop alerts grounded in your own data." },
];

const screenshotsEn: Array<Omit<ScreenshotCard, "src" | "imageTransform">> = [
  { title: "Home with your state today", description: "Open to your current state: flow or energy drop, and direction for the day." },
  { title: "A fast, tactile check-in", description: "A simple flow for recording mood and energy without unnecessary friction." },
  { title: "Insights and patterns", description: "Visualizations for noticing flow, drops, and your personal pattern." },
  { title: "Airia: state, flow, and direction", description: "A conversation that translates your state into practical direction for the day." },
];

const testimonialsEn = [
  { role: "Designer", content: "Airia is the first app that does not make me feel guilty for changing the plan when my energy drops. It breaks the goal into steps the size of my day." },
  { role: "Entrepreneur", content: "Noticing the exhaustion signal three days early changed everything. Fewer blackouts and more clarity about my limits." },
  { role: "Writer", content: "It is not another generic tracker: seeing my state and my flow window changes how I organize the day and where I put my intention." },
];

const faqsEn = [
  { question: "Is my data secure?", answer: "Your records are private and used to read your state and direct your day. We do not sell your data or use it to train public models." },
  { question: "Manifestation with an algorithm? Does that fit?", answer: "It fits because manifestation is state: frequency, vibration, field. Your mood and energy are the frequency you present to the world. Technology does not manifest for you — it measures and translates that state, like a thermometer shows a fever without curing it." },
  { question: "How much does it cost?", answer: "14 days free, the time the app needs to learn your personal pattern. Then R$ 29.90 per month or R$ 199 per year, with no hardware: it uses the phone and watch you already have." },
];

const heroHighlightsEn = [
  "See your flow window: time to create, decide, and manifest",
  "Notice the energy drop before you crash",
  "Get direction for the day from your real state",
];

const sectionTitleStyle = {
  margin: 0,
  fontSize: "clamp(28px, 4vw, 46px)",
  lineHeight: 1.05,
  letterSpacing: "-0.04em",
  color: BRAND.textWarm,
  fontWeight: 800,
  fontFamily: "'Plus Jakarta Sans', sans-serif",
} satisfies CSSProperties;

function AiriaConstellationLogo({
  size = 84,
  hybrid = false,
}: {
  size?: number;
  hybrid?: boolean;
}) {
  return (
    <svg viewBox="0 0 200 200" width={size} height={size} style={{ overflow: "visible", display: "block" }}>
      {hybrid ? (
        <g opacity="0.28">
          {[52, 70, 88].map((radius, index) => (
            <circle
              key={radius}
              cx="100"
              cy="100"
              r={radius}
              fill="none"
              stroke={BRAND.nectarine}
              strokeWidth="1"
              strokeDasharray={index === 1 ? "0" : "3 5"}
            />
          ))}
        </g>
      ) : null}

      <circle cx="90" cy="80" r="42" fill={LOGO.nectarine} fillOpacity="0.88" stroke="white" strokeWidth="1.5" />
      <circle cx="130" cy="85" r="32" fill={LOGO.menthe} fillOpacity="0.88" stroke="white" strokeWidth="1.5" />
      <circle cx="75" cy="115" r="28" fill={LOGO.lagune} fillOpacity="0.88" stroke="white" strokeWidth="1.5" />
      <circle cx="125" cy="120" r="30" fill={LOGO.rosa} fillOpacity="0.88" stroke="white" strokeWidth="1.5" />
      <circle cx="100" cy="100" r="16" fill={LOGO.nectarineLight} fillOpacity="0.98" stroke="white" strokeWidth="2" />

      {[
        [90, 80],
        [130, 85],
        [75, 115],
        [125, 120],
        [100, 100],
      ].map(([x, y], index) => (
        <circle key={`${x}-${y}-${index}`} cx={x} cy={y} r="2.2" fill={BRAND.nectarine} />
      ))}
    </svg>
  );
}

function AiriaWordmark({
  compact = false,
  align = "left",
}: {
  compact?: boolean;
  align?: "left" | "center";
}) {
  return (
    <div style={{ textAlign: align }}>
      <div
        style={{
          fontFamily: AIRIA_SERIF,
          fontStyle: "italic",
          fontSize: compact ? 24 : 34,
          lineHeight: 1,
          letterSpacing: "0.18em",
          textTransform: "lowercase",
          color: "#7FA890",
          marginBottom: compact ? 6 : 10,
        }}
      >
        airia
      </div>
      <div style={{ display: "flex", flexDirection: "column", gap: compact ? 0 : 2, alignItems: align === "center" ? "center" : "flex-start" }}>
        <span
          style={{
            fontFamily: "'Plus Jakarta Sans', sans-serif",
            fontSize: compact ? 18 : 28,
            lineHeight: 1,
            fontWeight: 300,
            letterSpacing: compact ? "0.28em" : "0.36em",
            textTransform: "uppercase",
            color: BRAND.textWarm,
          }}
        >
          Mood
        </span>
        <span
          style={{
            fontFamily: "'Plus Jakarta Sans', sans-serif",
            fontSize: compact ? 18 : 28,
            lineHeight: 1,
            fontWeight: 700,
            letterSpacing: compact ? "0.28em" : "0.36em",
            textTransform: "uppercase",
            color: BRAND.nectarine,
          }}
        >
          Energy
        </span>
      </div>
    </div>
  );
}

function SplashSection({
  kicker,
  title,
  subtitle,
  children,
}: {
  kicker: string;
  title: string;
  subtitle?: string;
  children: ReactNode;
}) {
  return (
    <section style={{ display: "flex", flexDirection: "column", gap: 28 }}>
      <div style={{ maxWidth: 760 }}>
        <p
          style={{
            margin: "0 0 12px",
            fontSize: 11,
            fontWeight: 800,
            letterSpacing: ".18em",
            textTransform: "uppercase",
            color: "var(--text-3)",
          }}
        >
          {kicker}
        </p>
        <h2 style={sectionTitleStyle}>{title}</h2>
        {subtitle ? (
          <p
            style={{
              margin: "14px 0 0",
              fontSize: 16,
              lineHeight: 1.75,
              color: "var(--text-2)",
              maxWidth: 680,
            }}
          >
            {subtitle}
          </p>
        ) : null}
      </div>
      {children}
    </section>
  );
}

function ScreenshotPhone({ shot }: { shot: ScreenshotCard }) {
  return (
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        gap: 14,
        padding: 18,
        borderRadius: 30,
        background: "rgba(255,255,255,.78)",
        border: "1px solid rgba(17,24,39,.06)",
        boxShadow: "0 22px 60px rgba(17,24,39,.08)",
      }}
    >
      <div
        style={{
          borderRadius: 32,
          background: "#171717",
          padding: 10,
          boxShadow: "0 28px 70px rgba(17,24,39,.18)",
        }}
      >
        <div
          style={{
            position: "relative",
            overflow: "hidden",
            borderRadius: 24,
            background: "#fff",
            aspectRatio: "9 / 19.5",
          }}
        >
          <div
            style={{
              position: "absolute",
              inset: "0 auto auto 50%",
              transform: "translateX(-50%)",
              width: 96,
              height: 24,
              borderRadius: "0 0 16px 16px",
              background: "#171717",
              zIndex: 2,
            }}
          />
          <img
            src={shot.src}
            alt={shot.title}
            style={{
              width: "100%",
              height: "100%",
              objectFit: "cover",
              display: "block",
              background: "linear-gradient(180deg, #FFFFFF 0%, #F7F4F1 100%)",
              transform: shot.imageTransform ?? "none",
              transformOrigin: "top center",
            }}
          />
        </div>
      </div>
      <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
        <h3
          style={{
            margin: 0,
            fontSize: 18,
            lineHeight: 1.2,
            fontWeight: 700,
            color: "var(--text-1)",
          }}
        >
          {shot.title}
        </h3>
        <p
          style={{
            margin: 0,
            fontSize: 13,
            lineHeight: 1.7,
            color: "var(--text-2)",
          }}
        >
          {shot.description}
        </p>
      </div>
    </div>
  );
}

/**
 * Tela inicial pública literal (Stitch 12): primeira tela cheia.
 * A landing longa existente continua abaixo como extras.
 * Inline de propósito: a folha compartilhada conflita com o Stitch;
 * transição só de cor, sem terracota.
 */
function PublicFirstScreen({
  l,
  navigate,
}: {
  l: (pt: string, en: string) => string;
  navigate: (to: string) => void;
}) {
  const colorTransition = "background-color 200ms ease, border-color 200ms ease, color 200ms ease, opacity 200ms ease";
  return (
    <section
      aria-label={l("Airia — Manifestação pelo estado", "Airia — Manifestation by state")}
      style={{
        minHeight: "100dvh",
        background: "#FEF8F6",
        color: "#1D1B1A",
        fontFamily: "'Plus Jakarta Sans', sans-serif",
        display: "flex",
        justifyContent: "center",
      }}
    >
      <div
        style={{
          width: "100%",
          maxWidth: 448,
          minHeight: "100dvh",
          boxSizing: "border-box",
          padding: "32px 24px",
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          gap: 32,
        }}
      >
        <main style={{ display: "flex", flexDirection: "column", gap: 32 }}>
          <header style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
            <span style={{ fontSize: 22, fontWeight: 700, lineHeight: "28px", letterSpacing: "-0.25px" }}>airia</span>
            <span
              style={{
                padding: "4px 12px",
                borderRadius: 999,
                background: "#FFD9DE",
                color: "#51212B",
                fontSize: 12,
                fontWeight: 600,
                lineHeight: "16px",
                letterSpacing: "0.2px",
                whiteSpace: "nowrap",
              }}
            >
              {l("Manifestação pelo estado", "Manifestation by state")}
            </span>
          </header>

          <section style={{ display: "flex", flexDirection: "column", alignItems: "center", textAlign: "center", gap: 16 }}>
            <div style={{ width: 176, height: 160, display: "flex", alignItems: "center", justifyContent: "center" }} aria-hidden="true">
              <svg viewBox="0 0 220 200" style={{ width: "100%", height: "100%" }}>
                <circle cx="110" cy="100" r="88" fill="#D8F0DF" opacity="0.55" />
                <circle cx="110" cy="100" r="72" fill="#D8F0DF" opacity="0.85" />
                <path d="M 38 56 L 42 46 L 46 56 L 56 60 L 46 64 L 42 74 L 38 64 L 28 60 Z" fill="#88B696" />
                <path d="M 176 44 L 179 37 L 182 44 L 189 47 L 182 50 L 179 57 L 176 50 L 169 47 Z" fill="#88B696" />
                <path d="M 110 28 C 152 28, 182 60, 182 104 C 182 146, 154 162, 110 162 C 66 162, 38 146, 38 104 C 38 60, 68 28, 110 28 Z" fill="#FFFDF9" stroke="#88B696" strokeWidth="3" />
                <ellipse cx="68" cy="110" rx="14" ry="8.5" fill="#FDB2BF" opacity="0.9" />
                <ellipse cx="152" cy="110" rx="14" ry="8.5" fill="#FDB2BF" opacity="0.9" />
                <path d="M 78 92 Q 86 82 94 92" fill="none" stroke="#1D1B1A" strokeWidth="3.5" strokeLinecap="round" />
                <path d="M 126 92 Q 134 82 142 92" fill="none" stroke="#1D1B1A" strokeWidth="3.5" strokeLinecap="round" />
                <path d="M 98 108 Q 110 120 122 108" fill="none" stroke="#1D1B1A" strokeWidth="3.5" strokeLinecap="round" />
              </svg>
            </div>
            <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
              <h1
                style={{
                  margin: 0,
                  fontSize: 32,
                  fontWeight: 800,
                  lineHeight: "38px",
                  letterSpacing: "-0.5px",
                  textWrap: "balance",
                }}
              >
                {l("Manifeste a partir de como você se sente.", "Manifest from how you feel.")}
              </h1>
              <p style={{ margin: 0, fontSize: 16, lineHeight: "24px", color: "#57423D", textWrap: "pretty" }}>
                {l(
                  "Acompanhe seu humor e energia todos os dias, perceba o que te eleva e entre na sua zona positiva com leveza.",
                  "Track your mood and energy every day, notice what lifts you, and step into your positive zone with ease.",
                )}
              </p>
            </div>
          </section>

          <section
            aria-label={l("Prévia do gráfico humor e energia", "Mood and energy chart preview")}
            style={{
              background: "#FFFFFF",
              borderRadius: 24,
              padding: 20,
              display: "flex",
              flexDirection: "column",
              gap: 16,
              boxShadow: "0 8px 24px rgba(29,27,26,0.06)",
            }}
          >
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
              <span style={{ fontSize: 16, fontWeight: 600, lineHeight: "22px" }}>
                {l("Humor × Energia", "Mood × Energy")}
              </span>
              <span
                style={{
                  padding: "4px 8px",
                  borderRadius: 999,
                  background: "#D8F0DF",
                  color: "#254F36",
                  fontSize: 12,
                  fontWeight: 600,
                  lineHeight: "16px",
                  letterSpacing: "0.2px",
                  whiteSpace: "nowrap",
                }}
              >
                {l("Zona positiva (7+)", "Positive zone (7+)")}
              </span>
            </div>
            <svg
              viewBox="0 0 320 140"
              style={{ width: "100%", height: "auto", overflow: "visible" }}
              role="img"
              aria-label={l(
                "Prévia do gráfico de humor e energia com faixa verde-menta na zona positiva",
                "Mood and energy chart preview with a mint band in the positive zone",
              )}
            >
              <rect x="24" y="16" width="286" height="44" rx="10" fill="#D8F0DF" />
              <line x1="24" y1="60" x2="310" y2="60" stroke="#88B696" strokeWidth="1.5" strokeDasharray="4 4" />
              <line x1="24" y1="92" x2="310" y2="92" stroke="#EDE7E5" strokeWidth="1" />
              <text x="14" y="24" textAnchor="end" fill="#57423D" fontSize="10" fontFamily="Plus Jakarta Sans" fontWeight="600">10</text>
              <text x="14" y="63" textAnchor="end" fill="#3D674D" fontSize="10" fontFamily="Plus Jakarta Sans" fontWeight="700">7</text>
              <text x="14" y="95" textAnchor="end" fill="#57423D" fontSize="10" fontFamily="Plus Jakarta Sans" fontWeight="500">4</text>
              <path d="M 38 92 C 68 88, 92 72, 118 68 C 148 64, 174 52, 206 46 C 238 40, 268 38, 298 34" fill="none" stroke="#8B716C" strokeWidth="2.5" strokeDasharray="5 4" strokeLinecap="round" />
              <path d="M 38 82 C 68 78, 92 58, 118 54 C 148 50, 174 38, 206 34 C 238 30, 268 28, 298 24" fill="none" stroke="#1D1B1A" strokeWidth="3" strokeLinecap="round" />
              <circle cx="206" cy="34" r="5" fill="#1D1B1A" />
              <circle cx="298" cy="24" r="6.5" fill="#3D674D" stroke="#FFFFFF" strokeWidth="2.5" />
              <text x="38" y="124" textAnchor="middle" fill="#57423D" fontSize="10" fontFamily="Plus Jakarta Sans" fontWeight="600">{l("Dia 1", "Day 1")}</text>
              <text x="168" y="124" textAnchor="middle" fill="#57423D" fontSize="10" fontFamily="Plus Jakarta Sans" fontWeight="600">{l("Dia 4", "Day 4")}</text>
              <text x="298" y="124" textAnchor="middle" fill="#3D674D" fontSize="10" fontFamily="Plus Jakarta Sans" fontWeight="800">{l("Hoje", "Today")}</text>
            </svg>
          </section>
        </main>

        <footer style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 16, paddingTop: 32 }}>
          <button
            type="button"
            onClick={() => navigate("/comecar")}
            style={{
              width: "100%",
              minHeight: 52,
              display: "inline-flex",
              alignItems: "center",
              justifyContent: "center",
              background: "#3D674D",
              color: "#FFFFFF",
              border: "none",
              borderRadius: 999,
              padding: "14px 32px",
              fontFamily: "inherit",
              fontSize: 15,
              fontWeight: 700,
              lineHeight: "20px",
              letterSpacing: "0.1px",
              cursor: "pointer",
              boxShadow: "0 8px 20px rgba(61,103,77,0.28)",
              transition: colorTransition,
            }}
          >
            {l("Começar agora", "Start now")}
          </button>
          <button
            type="button"
            onClick={() => navigate("/login")}
            style={{
              background: "none",
              border: "none",
              padding: "4px 8px",
              fontFamily: "inherit",
              fontSize: 15,
              fontWeight: 700,
              lineHeight: "20px",
              letterSpacing: "0.1px",
              color: "#3D674D",
              cursor: "pointer",
              transition: colorTransition,
            }}
          >
            {l("Já tenho conta", "I already have an account")}
          </button>
        </footer>
      </div>
    </section>
  );
}

export function SplashPage() {
  const l = useLocalizedCopy();
  const language = useLanguage();
  const navigate = useNavigate();

  /**
   * Esta é a única página pública do app, então é ela que carrega o SEO.
   *
   * Roda de novo a cada troca de idioma porque título, descrição, canônica e
   * `hreflang` mudam junto: a versão em inglês precisa se anunciar como inglesa
   * quando alguém copia o link. Aplicar isso no app inteiro seria errado —
   * as telas internas não são indexáveis e sobrescrever o título delas com
   * texto de marketing não ajuda ninguém.
   */
  useEffect(() => {
    applySeoMetadata(language);
  }, [language]);
  const localizedAudienceCards = audienceCards.map((card, index) => ({ ...card, title: l(card.title, audienceCardsEn[index].title), description: l(card.description, audienceCardsEn[index].description) }));
  const localizedFlowSteps = flowSteps.map((step, index) => ({ ...step, title: l(step.title, flowStepsEn[index].title), description: l(step.description, flowStepsEn[index].description) }));
  const localizedFeatures = features.map((feature, index) => ({ ...feature, title: l(feature.title, featuresEn[index].title), description: l(feature.description, featuresEn[index].description) }));
  const localizedScreenshots = screenshots.map((shot, index) => ({ ...shot, title: l(shot.title, screenshotsEn[index].title), description: l(shot.description, screenshotsEn[index].description) }));
  const localizedTestimonials = testimonials.map((item, index) => ({ ...item, role: l(item.role, testimonialsEn[index].role), content: l(item.content, testimonialsEn[index].content) }));
  const localizedFaqs = faqs.map((item, index) => ({ question: l(item.question, faqsEn[index].question), answer: l(item.answer, faqsEn[index].answer) }));
  const localizedHeroHighlights = heroHighlights.map((item, index) => l(item, heroHighlightsEn[index]));

  return (
    <>
      <PublicFirstScreen l={l} navigate={navigate} />
      {/* Extras da landing, abaixo da tela literal do Stitch. */}
    <div
      style={{
        minHeight: "100vh",
        position: "relative",
        overflowX: "hidden",
        background:
          "radial-gradient(circle at top left, rgba(143,192,164,.22), transparent 28%), radial-gradient(circle at 82% 18%, rgba(184,217,200,.24), transparent 24%), radial-gradient(circle at 16% 82%, rgba(212,196,224,.18), transparent 24%), linear-gradient(180deg, #FDF9F5 0%, #FFFDFC 100%)",
      }}
    >
      <div
        style={{
          maxWidth: "100%",
          margin: "0 auto",
          padding: "20px 16px 60px",
          display: "flex",
          flexDirection: "column",
          gap: 52,
        }}
      >
        <header
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            gap: 16,
            flexWrap: "wrap",
            width: "100%",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
            <AiriaConstellationLogo size={62} hybrid />
            <AiriaWordmark compact />
          </div>
        </header>

        <section
          style={{
            display: "grid",
            gridTemplateColumns: "1fr",
            gap: 28,
            alignItems: "center",
          }}
        >
          <div style={{ display: "flex", flexDirection: "column", gap: 28, position: "relative" }}>
            <div
              style={{
                position: "absolute",
                top: "50%",
                left: "50%",
                transform: "translate(-50%, -54%)",
                opacity: 0.13,
                pointerEvents: "none",
                zIndex: -1,
              }}
            >
              <AiriaConstellationLogo size={480} hybrid />
            </div>
            <div
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: 8,
                width: "fit-content",
                position: "relative",
                zIndex: 1,
                padding: "10px 14px",
                borderRadius: 999,
                background: "rgba(255,255,255,.78)",
                border: "1px solid rgba(17,24,39,.06)",
                color: "var(--text-2)",
                fontSize: 12,
                fontWeight: 700,
                boxShadow: "0 14px 28px rgba(17,24,39,.06)",
              }}
            >
              <Sparkles size={14} color="#4F8A6B" />
              {l("MANIFESTAÇÃO · ESTADO · FLOW", "MANIFESTATION · STATE · FLOW")}
            </div>

            <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
              <h1
                style={{
                  margin: 0,
                  fontSize: "clamp(36px, 9vw, 56px)",
                  lineHeight: 0.98,
                  letterSpacing: "-0.05em",
                  color: BRAND.textWarm,
                  fontWeight: 700,
                  fontFamily: "'Plus Jakarta Sans', sans-serif",
                  maxWidth: "100%",
                }}
              >
                  {l("Manifeste a partir do seu estado, não contra ele.", "Manifest from your state, not against it.")}
              </h1>
              <div style={{ display: "flex", flexDirection: "column", gap: 14, maxWidth: 660 }}>
                <p
                  style={{
                    margin: 0,
                    fontSize: 18,
                    lineHeight: 1.82,
                    color: BRAND.textSoft,
                  }}
                >
                  {l("Manifestação baseada no seu estado: o algoritmo lê humor, energia e sono, a IA traduz e direciona seu dia — criar e manifestar no flow, aliviar na queda energética.", "State-based manifestation: the algorithm reads mood, energy, and sleep, and AI translates it into direction for your day — create and manifest in flow, ease off when your energy drops.")}
                </p>
                <p
                  style={{
                    margin: 0,
                    fontSize: 13,
                    lineHeight: 1.6,
                    color: "var(--text-3)",
                  }}
                >
                  {l("14 dias grátis • Depois R$ 29,90/mês ou R$ 199/ano • Seus dados são privados.", "14 days free • Then R$ 29.90/month or R$ 199/year • Your data stays private.")}
                </p>
              </div>
            </div>

            <div style={{ display: "flex", flexDirection: "column", gap: 20, alignItems: "center" }}>
              <button
                type="button"
                onClick={() => navigate("/login?tab=criar")}
                style={{
                  border: "none",
                  background: BRAND.nectarine,
                  color: "#2C5340",
                  borderRadius: 22,
                  padding: "20px 40px",
                  fontSize: 18,
                  fontWeight: 800,
                  cursor: "pointer",
                  boxShadow: "0 24px 48px rgba(169,210,187,.32)",
                  display: "inline-flex",
                  alignItems: "center",
                  justifyContent: "center",
                  gap: 10,
                  width: "100%",
                  maxWidth: 400,
                }}
              >
                {l("Começar grátis", "Start free")}
                <ArrowRight size={20} />
              </button>
              
              <button
                type="button"
                onClick={() => navigate("/login")}
                style={{
                  border: "none",
                  background: "none",
                  color: BRAND.textSoft,
                  fontSize: 14,
                  fontWeight: 600,
                  cursor: "pointer",
                  textDecoration: "underline",
                  opacity: 0.8,
                }}
              >
                {l("Já tenho conta", "I already have an account")}
              </button>
            </div>
            <div
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: 8,
                width: "fit-content",
                padding: "9px 12px",
                borderRadius: 999,
                background: "rgba(184,217,200,.26)",
                border: "1px solid rgba(80,112,91,.14)",
                color: "#50705B",
                fontSize: 12,
                fontWeight: 800,
              }}
            >
              <Sparkles size={14} color="#50705B" />
              {l("14 dias grátis para aprender seu padrão", "14 days free to learn your pattern")}
            </div>

            <div
              style={{
                display: "grid",
                gridTemplateColumns: "1fr",
                gap: 12,
              }}
            >
              {localizedHeroHighlights.map((item) => (
                <div
                  key={item}
                  style={{
                    display: "flex",
                    alignItems: "flex-start",
                    gap: 10,
                    padding: 16,
                    borderRadius: 20,
                    background: "rgba(255,255,255,.72)",
                    border: "1px solid rgba(17,24,39,.06)",
                    boxShadow: "0 16px 32px rgba(107,91,87,.05)",
                  }}
                >
                  <ShieldCheck size={16} color={BRAND.menthe} style={{ marginTop: 2, flexShrink: 0 }} />
                  <p style={{ margin: 0, fontSize: 13, lineHeight: 1.7, color: BRAND.textSoft }}>{item}</p>
                </div>
              ))}
            </div>
          </div>

          <div style={{ position: "relative", minHeight: 480, display: "flex", alignItems: "center", justifyContent: "center", marginTop: 8 }}>
            <div
              style={{
                position: "absolute",
                inset: "8% auto auto 6%",
                width: 180,
                height: 180,
                borderRadius: "50%",
                background: "rgba(184,217,200,.46)",
                filter: "blur(24px)",
              }}
            />
            <div
              style={{
                position: "absolute",
                inset: "auto 4% 10% auto",
                width: 220,
                height: 220,
                borderRadius: "50%",
                background: "rgba(212,196,224,.24)",
                filter: "blur(30px)",
              }}
            />

            <div
              style={{
                width: "min(100%, 430px)",
                padding: 18,
                borderRadius: 36,
                background: "rgba(255,255,255,.68)",
                border: "1px solid rgba(17,24,39,.05)",
                boxShadow: "0 28px 80px rgba(107,91,87,.10)",
                backdropFilter: "blur(16px)",
                position: "relative",
                zIndex: 1,
              }}
            >
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  marginBottom: 14,
                  padding: "0 8px",
                }}
              >
                <div>
                  <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                    <AiriaConstellationLogo size={38} hybrid />
                    <div>
                      <p style={{ margin: 0, fontSize: 10, fontWeight: 800, letterSpacing: ".14em", textTransform: "uppercase", color: "var(--text-3)" }}>
                        Preview
                      </p>
                      <p style={{ margin: "4px 0 0", fontSize: 16, fontWeight: 700, color: BRAND.textWarm }}>
                        {l("Check-in, objetivos e padrões no mesmo lugar", "Check-in, goals, and patterns in one place")}
                      </p>
                    </div>
                  </div>
                </div>
                <div
                  style={{
                    padding: "8px 10px",
                    borderRadius: 999,
                    background: "rgba(143,192,164,.16)",
                    color: "#47795E",
                    fontSize: 11,
                    fontWeight: 800,
                  }}
                >
                  {l("Ao vivo", "Live")}
                </div>
              </div>

              <div
                style={{
                  borderRadius: 34,
                  background: "#171717",
                  padding: 10,
                  boxShadow: "0 34px 90px rgba(17,24,39,.24)",
                }}
              >
                <div style={{ position: "relative", overflow: "hidden", borderRadius: 26, aspectRatio: "9 / 19.5", background: "#fff" }}>
                  <div
                    style={{
                      position: "absolute",
                      inset: "0 auto auto 50%",
                      transform: "translateX(-50%)",
                      width: 110,
                      height: 26,
                      background: "#171717",
                      borderRadius: "0 0 18px 18px",
                      zIndex: 2,
                    }}
                  />
                  <img
                    src="/screenshots/home-page.png"
                    alt="Mood Energy home"
                    style={{
                      width: "100%",
                      height: "100%",
                      objectFit: "cover",
                      display: "block",
                    }}
                  />
                </div>
              </div>

              <div
                style={{
                  position: "absolute",
                  top: 172,
                  right: -20,
                  padding: "10px 13px",
                  borderRadius: 16,
                  background: "rgba(255,255,255,.96)",
                  border: "1px solid rgba(17,24,39,.06)",
                  boxShadow: "0 14px 32px rgba(107,91,87,.10)",
                  display: "flex",
                  alignItems: "center",
                  gap: 9,
                  maxWidth: 170,
                }}
              >
                <div
                  style={{
                    width: 30,
                    height: 30,
                    borderRadius: 10,
                    background: "rgba(143,192,164,.22)",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    flexShrink: 0,
                  }}
                >
                  <Waves size={14} color="#4F8A6B" />
                </div>
                <div style={{ display: "flex", flexDirection: "column", gap: 2 }}>
                  <span style={{ fontSize: 10, fontWeight: 800, color: "var(--text-3)", letterSpacing: ".08em", textTransform: "uppercase" }}>
                    Check-in
                  </span>
                  <span style={{ fontSize: 12, color: "var(--text-1)", fontWeight: 700, lineHeight: 1.3 }}>{l("Leitura do dia em poucos toques", "Read your day in a few taps")}</span>
                </div>
              </div>

              <div
                style={{
                  position: "absolute",
                  left: 12,
                  bottom: 42,
                  padding: "10px 13px",
                  borderRadius: 16,
                  background: "rgba(255,255,255,.94)",
                  border: "1px solid rgba(17,24,39,.06)",
                  boxShadow: "0 18px 36px rgba(107,91,87,.08)",
                  display: "flex",
                  alignItems: "center",
                  gap: 10,
                  maxWidth: 200,
                }}
              >
                <div
                  style={{
                    width: 34,
                    height: 34,
                    borderRadius: 14,
                    background: "rgba(184,217,200,.30)",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                  }}
                >
                  <Sparkles size={16} color="#5A7A64" />
                </div>
                <div style={{ display: "flex", flexDirection: "column", gap: 2 }}>
                  <span style={{ fontSize: 11, color: "var(--text-3)" }}>{l("Objetivos em passos", "Goals in steps")}</span>
                  <span style={{ fontSize: 13, fontWeight: 700, color: "var(--text-1)" }}>{l("Menos atrito, mais clareza", "Less friction, more clarity")}</span>
                </div>
              </div>
            </div>
          </div>
        </section>

        <SplashSection
          kicker={l("Para quem é", "Who it is for")}
          title={l("Feito para quem manifesta — e quer ver o próprio estado.", "Made for people who manifest — and want to see their own state.")}
          subtitle={l("Para praticantes de manifestação que querem saber, no dia concreto, se estão no estado de criar ou só se forçando. TDAH, perimenopausa e menopausa também funcionam aqui, como contexto.", "For manifestation practitioners who want to know, on a concrete day, whether they are in a state to create or just forcing it. ADHD, perimenopause, and menopause also work here, as context.")}
        >
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "1fr",
              gap: 18,
            }}
          >
            {localizedAudienceCards.map((card) => (
              <article
                key={card.title}
                style={{
                  padding: 24,
                  borderRadius: 28,
                background: "rgba(255,255,255,.74)",
                border: "1px solid rgba(17,24,39,.06)",
                boxShadow: "0 18px 44px rgba(107,91,87,.06)",
                minHeight: 220,
                display: "flex",
                flexDirection: "column",
                  justifyContent: "flex-start",
                  gap: 16,
                }}
              >
                <div
                  style={{
                    width: 44,
                    height: 44,
                    borderRadius: 18,
                    background: "linear-gradient(135deg, rgba(143,192,164,.22) 0%, rgba(212,196,224,.22) 100%)",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                  }}
                >
                  <Sparkles size={18} color="#4F8A6B" />
                </div>
                <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                  <h3 style={{ margin: 0, fontSize: 22, lineHeight: 1.12, color: BRAND.textWarm }}>{card.title}</h3>
                  <p style={{ margin: 0, fontSize: 14, lineHeight: 1.8, color: BRAND.textSoft }}>{card.description}</p>
                </div>
              </article>
            ))}
          </div>
        </SplashSection>

        <SplashSection
          kicker={l("O que dizem", "What people say")}
          title={l("Quem já usa para ver o próprio estado.", "People already using Airia to see their own state.")}
        >
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "1fr",
              gap: 18,
            }}
          >
            {localizedTestimonials.map((t) => (
              <article
                key={t.name}
                style={{
                  padding: 24,
                  borderRadius: 28,
                  background: "rgba(255,255,255,.86)",
                  border: "1px solid rgba(17,24,39,.06)",
                  boxShadow: "0 18px 44px rgba(107,91,87,.06)",
                  display: "flex",
                  flexDirection: "column",
                  gap: 14,
                }}
              >
                <div style={{ display: "flex", gap: 4 }}>
                  {[1, 2, 3, 4, 5].map((s) => (
                    <Sparkles key={s} size={14} color="#8FC0A4" />
                  ))}
                </div>
                <p style={{ margin: 0, fontSize: 16, fontStyle: "italic", lineHeight: 1.6, color: BRAND.textWarm }}>
                  "{t.content}"
                </p>
                <div style={{ display: "flex", flexDirection: "column" }}>
                  <span style={{ fontSize: 14, fontWeight: 700, color: BRAND.textWarm }}>{t.name}</span>
                  <span style={{ fontSize: 12, color: BRAND.textSoft }}>{t.role}</span>
                </div>
              </article>
            ))}
          </div>
        </SplashSection>

        <section
          style={{
            padding: "clamp(28px, 4vw, 44px)",
            borderRadius: 32,
            background: "rgba(255,255,255,.86)",
            border: "1px solid rgba(17,24,39,.06)",
            boxShadow: "0 18px 44px rgba(107,91,87,.06)",
            display: "flex",
            flexDirection: "column",
            gap: 24,
          }}
        >
          <p
            style={{
              margin: 0,
              fontSize: 11,
              fontWeight: 800,
              letterSpacing: ".18em",
              textTransform: "uppercase",
              color: "var(--text-3)",
            }}
          >
            {l("Diferenciais", "What makes Airia different")}
          </p>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 10 }}>
            {[l("Conteúdo sem ferramenta", "Content without a tool"), l("Tracker genérico", "Generic tracker"), l("Forçar no dia de baixa", "Forcing it on a low day")].map((label) => (
              <div
                key={label}
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: 8,
                  padding: "10px 16px",
                  borderRadius: 999,
                  background: "rgba(239,68,68,.06)",
                  border: "1px solid rgba(239,68,68,.12)",
                  color: "#46785C",
                  fontSize: 13,
                  fontWeight: 600,
                  textDecoration: "line-through",
                  textDecorationColor: "rgba(160,80,80,.4)",
                }}
              >
                {label}
              </div>
            ))}
          </div>
          <div
            style={{
              display: "flex",
              alignItems: "flex-start",
              gap: 14,
              padding: "18px 24px",
              borderRadius: 20,
              background: "rgba(184,217,200,.12)",
              border: "1px solid rgba(184,217,200,.28)",
            }}
          >
            <Sparkles size={20} color="#5A7A64" style={{ flexShrink: 0, marginTop: 2 }} />
            <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
              <p style={{ margin: 0, fontSize: "clamp(17px, 2.2vw, 22px)", fontWeight: 700, color: BRAND.textWarm, lineHeight: 1.3 }}>
                {l("Tudo é energia. A Airia lê a sua.", "Everything is energy. Airia reads yours.")}
              </p>
              <p style={{ margin: 0, fontSize: 14, lineHeight: 1.8, color: BRAND.textSoft }}>
                {l("O mercado de manifestação é cheio de conteúdo e quase não tem ferramenta prática de estado. A Airia é essa ferramenta: o algoritmo lê, a IA traduz, você manifesta a partir do estado certo.", "The manifestation market is full of content and almost no practical state tool. Airia is that tool: the algorithm reads, AI translates, you manifest from the right state.")}
              </p>
            </div>
          </div>
        </section>

        <SplashSection
          kicker={l("Como funciona", "How it works")}
          title={l("Check-in, leitura do estado, direcionamento do dia.", "Check-in, state reading, direction for the day.")}
          subtitle={l("Em 7 a 14 dias o app aprende seu padrão individual. A partir daí, cada dia vem com a leitura do seu estado e o que fazer com ele.", "In 7 to 14 days the app learns your personal pattern. From then on, each day comes with a reading of your state and what to do with it.")}
        >
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "1fr",
              gap: 18,
            }}
          >
            {localizedFlowSteps.map((step) => (
              <article
                key={step.eyebrow}
                style={{
                  padding: 24,
                  borderRadius: 28,
                  background: "rgba(255,255,255,.82)",
                  border: "1px solid rgba(17,24,39,.06)",
                  boxShadow: "0 18px 44px rgba(107,91,87,.05)",
                  display: "flex",
                  flexDirection: "column",
                  gap: 18,
                }}
              >
                <span
                  style={{
                    width: "fit-content",
                    padding: "8px 12px",
                    borderRadius: 999,
                    background: "rgba(143,192,164,.16)",
                    color: "#43765C",
                    fontSize: 11,
                    fontWeight: 800,
                    letterSpacing: ".12em",
                    textTransform: "uppercase",
                  }}
                >
                  {step.eyebrow}
                </span>
                <h3 style={{ margin: 0, fontSize: 24, lineHeight: 1.08, color: BRAND.textWarm }}>{step.title}</h3>
                <p style={{ margin: 0, fontSize: 14, lineHeight: 1.8, color: BRAND.textSoft }}>{step.description}</p>
              </article>
            ))}
          </div>
        </SplashSection>

        <SplashSection
          kicker={l("Funções", "Features")}
          title={l("O que muda quando você vê a própria frequência", "What changes when you see your own frequency")}
          subtitle={l("Criar e decidir no flow. Aliviar e adiar na queda. Sem se forçar contra o próprio estado.", "Create and decide in flow. Ease off and postpone in the drop. Without forcing yourself against your own state.")}
        >
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "1fr",
              gap: 18,
            }}
          >
            {localizedFeatures.map((feature) => {
              const Icon = feature.icon;

              return (
                <article
                  key={feature.title}
                  style={{
                  padding: 22,
                  borderRadius: 26,
                  background: "rgba(255,255,255,.74)",
                  border: "1px solid rgba(17,24,39,.06)",
                  boxShadow: "0 18px 44px rgba(107,91,87,.05)",
                  display: "flex",
                  flexDirection: "column",
                  gap: 16,
                  }}
                >
                  <div
                    style={{
                    width: 46,
                    height: 46,
                    borderRadius: 18,
                    background: "linear-gradient(135deg, rgba(143,192,164,.18), rgba(184,217,200,.18))",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    }}
                  >
                    <Icon size={20} color="#6C5D59" />
                  </div>
                  <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                    <h3 style={{ margin: 0, fontSize: 18, color: BRAND.textWarm }}>{feature.title}</h3>
                    <p style={{ margin: 0, fontSize: 13, lineHeight: 1.75, color: BRAND.textSoft }}>{feature.description}</p>
                  </div>
                </article>
              );
            })}
          </div>
        </SplashSection>

        <SplashSection
          kicker={l("Dúvidas frequentes", "Frequently asked questions")}
          title={l("Tudo o que você precisa saber para começar.", "Everything you need to know to get started.")}
        >
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "1fr",
              gap: 18,
            }}
          >
            {localizedFaqs.map((f) => (
              <article
                key={f.question}
                style={{
                  padding: 24,
                  borderRadius: 28,
                  background: "rgba(255,255,255,.82)",
                  border: "1px solid rgba(17,24,39,.06)",
                  boxShadow: "0 18px 44px rgba(107,91,87,.05)",
                  display: "flex",
                  flexDirection: "column",
                  gap: 12,
                }}
              >
                <h3 style={{ margin: 0, fontSize: 18, fontWeight: 700, color: BRAND.textWarm }}>{f.question}</h3>
                <p style={{ margin: 0, fontSize: 14, lineHeight: 1.7, color: BRAND.textSoft }}>{f.answer}</p>
              </article>
            ))}
          </div>
        </SplashSection>

        <SplashSection
          kicker={l("Veja o app em ação", "See the app in action")}
          title={l("Seu estado na tela, seu dia direcionado", "Your state on screen, your day directed")}
          subtitle={l("Cada tela mostra onde você está — flow ou queda energética — e o que fazer com isso na prática.", "Every screen shows where you are — flow or energy drop — and what to do with it in practice.")}
        >
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "1fr",
              gap: 22,
            }}
          >
            {localizedScreenshots.map((shot) => (
              <ScreenshotPhone key={shot.title} shot={shot} />
            ))}
          </div>
        </SplashSection>

        <section
          style={{
            padding: "36px clamp(22px, 5vw, 44px)",
            borderRadius: 34,
            background:
              "linear-gradient(135deg, rgba(255,255,255,.9) 0%, rgba(234,244,238,.98) 52%, rgba(196,224,210,.44) 100%)",
            border: "1px solid rgba(17,24,39,.06)",
            boxShadow: "0 24px 56px rgba(107,91,87,.08)",
            display: "grid",
            gridTemplateColumns: "1fr",
            gap: 24,
            alignItems: "center",
          }}
        >
          <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
            <p
              style={{
                margin: 0,
                fontSize: 11,
                fontWeight: 800,
                letterSpacing: ".16em",
                textTransform: "uppercase",
                color: "var(--text-3)",
              }}
            >
              {l("Pronto para começar", "Ready to start")}
            </p>
            <h2
              style={{
                margin: 0,
                fontSize: "clamp(28px, 4vw, 46px)",
                lineHeight: 1.02,
                letterSpacing: "-0.05em",
                color: BRAND.textWarm,
                fontWeight: 800,
              }}
            >
              {l("Pare de manifestar contra o próprio estado.", "Stop manifesting against your own state.")}
            </h2>
            <p style={{ margin: 0, fontSize: 16, lineHeight: 1.8, color: BRAND.textSoft, maxWidth: 620 }}>
              {l("14 dias grátis para o app aprender seu padrão. Depois, R$ 29,90 por mês ou R$ 199 por ano. Tudo é energia — comece a ler a sua.", "14 days free for the app to learn your pattern. Then R$ 29.90 per month or R$ 199 per year. Everything is energy — start reading yours.")}
            </p>
          </div>

          <div style={{ display: "flex", flexDirection: "column", gap: 20, alignItems: "center", width: "100%" }}>
            <button
              type="button"
              onClick={() => navigate("/login?tab=criar")}
              style={{
                border: "none",
                background: BRAND.nectarine,
                color: "#2C5340",
                borderRadius: 22,
                padding: "20px 40px",
                fontSize: 18,
                fontWeight: 800,
                cursor: "pointer",
                boxShadow: "0 22px 44px rgba(169,210,187,.28)",
                width: "100%",
                maxWidth: 400,
              }}
            >
              {l("Começar 14 dias grátis", "Start 14 days free")}
            </button>
            <button
              type="button"
              onClick={() => navigate("/login")}
              style={{
                border: "none",
                background: "none",
                color: BRAND.textSoft,
                fontSize: 14,
                fontWeight: 600,
                cursor: "pointer",
                textDecoration: "underline",
                opacity: 0.8,
              }}
            >
              {l("Entrar na conta", "Sign in")}
            </button>
          </div>
        </section>

        <footer
          style={{
            marginTop: 40,
            paddingTop: 30,
            borderTop: "1px solid rgba(107,91,87,0.08)",
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            flexWrap: "wrap",
            gap: 20
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <AiriaConstellationLogo size={32} />
            <span style={{ fontSize: 13, color: BRAND.textSoft, fontWeight: 500 }}>
              &copy; {new Date().getFullYear()} Airia Health. {l("Todos os direitos reservados.", "All rights reserved.")}
            </span>
          </div>
          <div style={{ display: "flex", gap: 24 }}>
            <button 
              onClick={() => navigate("/privacy")}
              style={{ background: "none", border: "none", cursor: "pointer", fontSize: 13, color: BRAND.textSoft, fontWeight: 600 }}
            >
              {l("Política de Privacidade", "Privacy Policy")}
            </button>
            <button 
              onClick={() => navigate("/terms")}
              style={{ background: "none", border: "none", cursor: "pointer", fontSize: 13, color: BRAND.textSoft, fontWeight: 600 }}
            >
              {l("Termos de Uso", "Terms of Use")}
            </button>
          </div>
        </footer>
      </div>
    </div>
    </>
  );
}
