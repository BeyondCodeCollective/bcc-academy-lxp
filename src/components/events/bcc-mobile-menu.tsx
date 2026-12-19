"use client";

import Link from "next/link";
import { useEffect, useId, useRef, useState } from "react";
import { CaretDown, List, X } from "@phosphor-icons/react";
import { BccLearnPanel } from "@/components/events/bcc-learn-panel";
import { NAV, QUICK_LINKS } from "@/lib/bcc-site-nav";

// The phone menu from wearebcc.org (src/v01/ui/MobileMenu.tsx): a Menu button that opens a panel
// under the header, direct links first, then Programs and About as folding groups.
export function BccMobileMenu() {
  const [open, setOpen] = useState(false);
  const panelId = useId();
  const toggle = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      setOpen(false);
      toggle.current?.focus();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  return (
    <div className="bcc-mm">
      <button ref={toggle} type="button" className="bcc-mm-toggle font-mono" aria-expanded={open} aria-controls={panelId} onClick={() => setOpen((v) => !v)}>
        <span>Menu</span>
        {open ? <X size={16} weight="bold" aria-hidden="true" /> : <List size={16} weight="bold" aria-hidden="true" />}
      </button>
      <div id={panelId} className="bcc-mm-panel" hidden={!open} onClick={(e) => { if ((e.target as HTMLElement).closest("a")) setOpen(false); }}>
        <ul className="bcc-mm-quick font-mono">
          {QUICK_LINKS.map((l) => (
            <li key={l.label}>
              {l.href.startsWith("/") ? <Link href={l.href}>{l.label}</Link> : <a href={l.href}>{l.label}</a>}
            </li>
          ))}
        </ul>
        <nav aria-label="Primary">
          <ul className="bcc-mm-list">
            {NAV.map((n) => (
              <li key={n.label} className="bcc-mm-entry">
                {n.learn ? (
                  <details>
                    <summary className="bcc-mm-heading font-display">
                      {n.label}
                      <CaretDown size={18} weight="bold" aria-hidden="true" className="bcc-mm-caret" />
                    </summary>
                    <div className="bcc-mm-learn"><BccLearnPanel compact /></div>
                  </details>
                ) : n.children ? (
                  <details>
                    <summary className="bcc-mm-heading font-display">
                      {n.label}
                      <CaretDown size={18} weight="bold" aria-hidden="true" className="bcc-mm-caret" />
                    </summary>
                    <ul className="bcc-mm-children">
                      {n.children.map((c) => (
                        <li key={c.title}>
                          <a href={c.href} className="bcc-mm-child">
                            <span className="bcc-mm-childtitle font-display">{c.title}</span>
                            <span className="bcc-mm-childtext">{c.text}</span>
                          </a>
                        </li>
                      ))}
                    </ul>
                  </details>
                ) : n.href.startsWith("/") ? (
                  <Link href={n.href} className="bcc-mm-heading font-display">{n.label}</Link>
                ) : (
                  <a href={n.href} className="bcc-mm-heading font-display">{n.label}</a>
                )}
              </li>
            ))}
          </ul>
        </nav>
      </div>
    </div>
  );
}
