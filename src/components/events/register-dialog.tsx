"use client";

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { X } from "@phosphor-icons/react";

// One Register button; the form lives in a dialog (desktop) or a full-screen
// bottom sheet (phone). Not a native <dialog>: hCaptcha's challenge is
// appended to <body> and would render underneath the top layer.

const FOCUSABLE = 'a[href],button:not([disabled]),input:not([disabled]):not([tabindex="-1"]),select,textarea,[tabindex]:not([tabindex="-1"])';

export function RegisterDialog({
  label,
  title,
  className,
  children,
}: {
  label: string;
  title: string;
  className: string;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  // Mount the form on first open so the captcha script does not load for visitors who never register.
  const [mounted, setMounted] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);

  const show = useCallback(() => {
    setMounted(true);
    setOpen(true);
  }, []);
  const close = useCallback(() => {
    setOpen(false);
    trigger.current?.focus();
  }, []);

  // Deep links: /events/<slug>/register or any URL ending in #register.
  useEffect(() => {
    const check = () => {
      if (window.location.hash === "#register" || /\/register\/?$/.test(window.location.pathname)) show();
    };
    check();
    window.addEventListener("hashchange", check);
    return () => window.removeEventListener("hashchange", check);
  }, [show]);

  useEffect(() => {
    if (!open) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const first = panel.current?.querySelector<HTMLElement>("input:not([tabindex='-1'])") ?? panel.current;
    first?.focus();
    return () => {
      document.body.style.overflow = prev;
    };
  }, [open]);

  function onKeyDown(e: React.KeyboardEvent) {
    if (e.key === "Escape") {
      e.stopPropagation();
      close();
      return;
    }
    if (e.key !== "Tab" || !panel.current) return;
    const items = Array.from(panel.current.querySelectorAll<HTMLElement>(FOCUSABLE)).filter((el) => el.offsetParent !== null);
    if (items.length === 0) return;
    const a = items[0];
    const z = items[items.length - 1];
    if (e.shiftKey && document.activeElement === a) {
      e.preventDefault();
      z.focus();
    } else if (!e.shiftKey && document.activeElement === z) {
      e.preventDefault();
      a.focus();
    }
  }

  return (
    <>
      <button ref={trigger} type="button" data-bcc-cta aria-haspopup="dialog" onClick={show} className={className}>
        {label}
      </button>
      {mounted && (
        <div
          hidden={!open}
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 sm:items-center sm:p-6"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) close();
          }}
          onKeyDown={onKeyDown}
        >
          <div
            ref={panel}
            role="dialog"
            aria-modal="true"
            aria-label={title}
            tabIndex={-1}
            className="relative flex h-dvh w-full flex-col overflow-y-auto bg-white px-5 pt-14 pb-[max(1.5rem,env(safe-area-inset-bottom))] text-ink sm:h-auto sm:max-h-[90dvh] sm:max-w-xl sm:rounded-2xl sm:px-8 sm:pb-8 sm:shadow-2xl"
          >
            <button
              type="button"
              onClick={close}
              aria-label="Close"
              className="absolute top-2 right-2 inline-flex size-11 items-center justify-center rounded-full text-ink hover:bg-black/5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--primary)]"
            >
              <X size={22} weight="bold" aria-hidden="true" />
            </button>
            {children}
          </div>
        </div>
      )}
    </>
  );
}
