"use client";

import { useEffect, useRef, useState } from "react";

// Code for one step: a Copy code button, then a quiet "Show code" link that opens a compact light
// box. The highlighted HTML is made on the server (Shiki), so nothing heavy ships here; when it is
// missing the same text shows as plain monospace.

export function StepCode({ code, html, id }: { code: string; html: string | null; id: string }) {
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);

  async function copy() {
    try {
      await navigator.clipboard.writeText(code);
    } catch {
      return;
    }
    setCopied(true);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setCopied(false), 2000);
  }

  const boxId = `code-${id}`;
  return (
    <>
      <button
        type="button"
        onClick={copy}
        aria-label={copied ? "Code copied" : "Copy code for this step"}
        className="inline-flex min-h-11 items-center justify-center border border-ink bg-transparent px-5 font-mono text-sm uppercase tracking-[0.04em] text-ink hover:bg-ink hover:text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--primary)]"
      >
        {copied ? "Copied" : "Copy code"}
      </button>
      <span role="status" className="sr-only">{copied ? "Code copied to clipboard" : ""}</span>
      <div>
        <button
          type="button"
          onClick={() => setOpen((o) => !o)}
          aria-expanded={open}
          aria-controls={boxId}
          className="inline-flex min-h-11 items-center text-base text-ink underline underline-offset-[3px] hover:text-[var(--primary)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--primary)]"
        >
          {open ? "Hide code" : "Show code"}
        </button>
      </div>
      <div id={boxId} hidden={!open} className="border border-[var(--rule)] bg-[#f6f6f2]">
        <p className="px-3 pt-2 font-mono text-micro uppercase tracking-[0.06em] text-ink-faint">Paste into Xcode</p>
        {html ? (
          <div
            tabIndex={0}
            aria-label="Code"
            className="max-h-[calc(12*1.55*0.8125rem+1rem)] overflow-auto px-3 pb-2.5 pt-1.5 text-[0.8125rem] leading-[1.55] [&_pre]:!bg-transparent [&_pre]:m-0 [&_code]:font-mono"
            dangerouslySetInnerHTML={{ __html: html }}
          />
        ) : (
          <pre tabIndex={0} className="m-0 max-h-[calc(12*1.55*0.8125rem+1rem)] overflow-auto px-3 pb-2.5 pt-1.5 font-mono text-[0.8125rem] leading-[1.55] text-ink"><code>{code}</code></pre>
        )}
      </div>
    </>
  );
}
