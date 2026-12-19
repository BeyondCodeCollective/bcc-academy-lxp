// A topic that is planned but not recorded yet: same flyer, no link, no player.
const TONES = ["peach", "cobalt", "lemon", "forest"] as const;

export function ComingSoonCard({ title, index }: { title: string; index: number }) {
  return (
    <li data-bcc-flyer data-tone={TONES[index % TONES.length]} style={{ "--tilt": "0deg", opacity: 0.7 } as React.CSSProperties}>
      <div data-bcc-flyer-photo />
      <h3 className="font-display" data-bcc-flyer-title>{title}</h3>
      <span className="mt-auto inline-flex w-fit items-center border border-current px-3 py-1 font-mono text-[0.8125rem] uppercase tracking-[0.12em]">Coming soon</span>
    </li>
  );
}
