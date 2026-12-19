"use client";

import { useEffect, useState } from "react";
import { ArrowRight } from "@phosphor-icons/react";
import { LEARN } from "@/lib/bcc-site-nav";

// The two halves of the Learn menu (wearebcc.org src/v01/ui/LearnPanel.tsx): live sessions on one
// side, on-demand series on the other. Sessions come from this app's public events feed, so a date
// that is not on the calendar is never shown. Styles: .bcc-learn-* in globals.css.

type Session = { slug: string; title: string; starts_at: string; timezone: string; format: string | null; description: string; register_url: string };

function useSessions(): Session[] | null {
  const [sessions, setSessions] = useState<Session[] | null>(null);
  useEffect(() => {
    let live = true;
    fetch("/api/public/events?brand=bcc&when=upcoming&limit=2")
      .then((r) => (r.ok ? r.json() : { events: [] }))
      .then((d: { events?: Session[] }) => live && setSessions(d.events ?? []))
      .catch(() => live && setSessions([]));
    return () => { live = false; };
  }, []);
  return sessions;
}

function parts(s: Session) {
  const d = new Date(s.starts_at);
  const f = (o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("en-US", { timeZone: s.timezone, ...o }).format(d);
  const format = s.format === "virtual" ? "Online" : s.format === "in_person" ? "In person" : null;
  return {
    month: f({ month: "short" }),
    day: f({ day: "numeric" }),
    when: [f({ weekday: "short" }), f({ hour: "numeric", minute: "2-digit", timeZoneName: "short" }), format].filter(Boolean).join(" · "),
  };
}

export function BccLearnPanel({ compact = false }: { compact?: boolean }) {
  const sessions = useSessions();
  const series = compact ? LEARN.onDemand.series.slice(0, 3) : LEARN.onDemand.series;
  return (
    <div className={`bcc-learn${compact ? " bcc-learn-compact" : ""}`}>
      <section className="bcc-learn-half" aria-label={LEARN.live.label}>
        <p className="bcc-learn-label font-mono bcc-learn-live" aria-hidden="true">{LEARN.live.label}</p>
        {!compact && <p className="bcc-learn-blurb">{LEARN.live.blurb}</p>}
        {sessions && sessions.length > 0 && (
          <ul className="bcc-learn-sessions">
            {sessions.map((s) => {
              const p = parts(s);
              return (
                <li key={s.slug}>
                  <a href={s.register_url} className="bcc-learn-session">
                    <span className="bcc-learn-date font-display" aria-hidden="true"><span className="bcc-learn-month">{p.month}</span><span className="bcc-learn-daynum">{p.day}</span></span>
                    <span className="bcc-learn-stext">
                      <span className="bcc-learn-stitle font-display">{s.title}</span>
                      <span className="bcc-learn-when font-mono">{p.when}</span>
                      {!compact && <span className="bcc-learn-sblurb">{s.description}</span>}
                    </span>
                  </a>
                </li>
              );
            })}
          </ul>
        )}
        {sessions && sessions.length === 0 && <p className="bcc-learn-empty">{LEARN.live.empty}</p>}
        <ul className="bcc-learn-links font-display">
          {[LEARN.live.every, LEARN.live.centers].map((l) => (
            <li key={l.label}><a href={l.href} className="bcc-learn-rowlink">{l.label}<ArrowRight size={16} weight="bold" aria-hidden="true" /></a></li>
          ))}
        </ul>
      </section>
      <section className="bcc-learn-half bcc-learn-demand" aria-label={LEARN.onDemand.label}>
        <p className="bcc-learn-label font-mono" aria-hidden="true">{LEARN.onDemand.label}</p>
        {!compact && <p className="bcc-learn-blurb">{LEARN.onDemand.blurb}</p>}
        <ul className="bcc-learn-series">
          {series.map((s) => (
            <li key={s.slug}>
              <a href={s.href} className="bcc-learn-serieslink">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={s.thumb} alt="" width={112} height={63} loading="lazy" className="bcc-learn-thumb" />
                <span className="bcc-learn-stitle font-display">{s.title}</span>
              </a>
            </li>
          ))}
          <li>
            <a href={LEARN.onDemand.all.href} className="bcc-learn-all font-display">{LEARN.onDemand.all.label}<ArrowRight size={18} weight="bold" aria-hidden="true" /></a>
          </li>
        </ul>
        <a href={LEARN.onDemand.stuck.href} className="bcc-learn-stuck">{LEARN.onDemand.stuck.label}</a>
      </section>
    </div>
  );
}
