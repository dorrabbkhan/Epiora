// Use-with-AI page (v1.2 plan Task 20, design §7): how an AI
// assistant reaches Epiora's tools — the local MCP server (nothing
// leaves the machine) and the hosted calculator endpoint — with the
// client set-up snippets and the privacy text of docs/mcp/privacy.md
// rendered here per spec §4.5 ("rendered in the app"). Static copy;
// no store, no worker.
import { useWithAiT } from '../use-with-ai-strings';
import styles from './routes.module.css';

function Snippet({ label, children }: { label: string; children: string }) {
  return (
    <figure className={styles.snippet}>
      <figcaption>{label}</figcaption>
      <pre>
        <code>{children}</code>
      </pre>
    </figure>
  );
}

export function UseWithAiScreen() {
  const s = useWithAiT;
  return (
    <div className={`${styles.page} ${styles.useWithAi}`}>
      <h1>{s.title}</h1>
      <p>{s.intro}</p>

      <h2>{s.localTitle}</h2>
      <p>{s.localIntro}</p>
      <Snippet label={s.localCommandLabel}>{s.localCommand}</Snippet>
      <Snippet label={s.localSnippetLabel}>{s.localSnippet}</Snippet>
      <p>{s.localAllowNote}</p>

      <h2>{s.hostedTitle}</h2>
      <p>{s.hostedIntro}</p>
      <p>
        <code>{s.hostedUrl}</code>
      </p>
      <Snippet label={s.hostedSnippetLabel}>{s.hostedSnippet}</Snippet>

      <h2>{s.privacyTitle}</h2>
      <h3>{s.privacyLocalTitle}</h3>
      <p>{s.privacyLocalIntro}</p>
      <ul>
        {s.privacyLocalBullets.map((item) => (
          <li key={item}>{item}</li>
        ))}
      </ul>
      <p>{s.privacyLocalAssistant}</p>

      <h3>{s.privacyHostedTitle}</h3>
      <p>{s.privacyHostedIntro}</p>
      <p>{s.privacyHostedPlatform}</p>
      <p>{s.privacyHostedCounts}</p>
      <ul>
        {s.privacyHostedBullets.map((item) => (
          <li key={item}>{item}</li>
        ))}
      </ul>
      <p>{s.privacyHostedExample}</p>

      <h3>{s.privacyContactTitle}</h3>
      <p>
        {s.privacyContactBeforeLink}{' '}
        <a href={s.privacyContactUrl}>{s.privacyContactLinkLabel}</a>.
      </p>
    </div>
  );
}
