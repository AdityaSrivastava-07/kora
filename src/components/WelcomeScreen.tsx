import { KoraLogo } from './KoraLogo';

interface WelcomeScreenProps {
  onSelectPrompt: (prompt: string) => void;
}

const STARTER_PROMPTS = [
  {
    label: 'Debug a tricky function',
    prompt: 'Help me find edge cases and potential bugs in a TypeScript function I will paste next.',
  },
  {
    label: 'Explain a concept simply',
    prompt: 'Explain how transformer attention works using an intuitive analogy and minimal math.',
  },
  {
    label: 'Write a clean SQL query',
    prompt: 'Write a PostgreSQL query using window functions to rank top customers by monthly spend.',
  },
  {
    label: 'Brainstorm project ideas',
    prompt: 'Give me 5 focused weekend developer tool ideas that run completely locally without cloud APIs.',
  },
];

export function WelcomeScreen({ onSelectPrompt }: WelcomeScreenProps) {
  return (
    <div className="welcome-container">
      <div className="welcome-logo">
        <KoraLogo size={72} isLoading={true} className="welcome-kora-logo" />
      </div>
      <h1 className="welcome-title">Where should we start?</h1>
      <div className="starter-chips">
        {STARTER_PROMPTS.map((item) => (
          <button
            key={item.label}
            type="button"
            className="starter-chip"
            onClick={() => onSelectPrompt(item.prompt)}
          >
            {item.label}
          </button>
        ))}
      </div>
    </div>
  );
}
