import { realShowcaseApps } from "@/lib/code-along/showcase";

// Renders nothing until src/lib/code-along/showcase.ts holds at least one real app.
export function Showcase() {
  const apps = realShowcaseApps();
  if (apps.length === 0) return null;
  return (
    <section className="ca-show" aria-labelledby="ca-show-h">
      <div className="ca-wrap">
        <p className="ca-eyebrow">Built with the playlist</p>
        <h2 id="ca-show-h" className="ca-display">Apps already <span className="ca-mark">finished</span></h2>
        <ul className="ca-apps">
          {apps.map((a) => (
            <li key={a.name} className="ca-app">
              {a.image ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={a.image} alt={a.imageAlt ?? ""} />
              ) : null}
              <div className="ca-app-body">
                <h3 className="ca-display">{a.name}</h3>
                <p>{a.blurb}</p>
                {a.by ? <p className="ca-mono">By {a.by}</p> : null}
                {a.href ? <a className="ca-btn sec" href={a.href} rel="noopener noreferrer" target="_blank">See it →</a> : null}
              </div>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
