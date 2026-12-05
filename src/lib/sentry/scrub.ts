import type { Breadcrumb, ErrorEvent } from "@sentry/nextjs";

// Learners are partly minors, so nothing identifying leaves the app. The
// policy is allowlist-shaped: drop whole fields (user, request body, cookies,
// headers, query strings) instead of trying to spot PII inside them, then
// redact the one pattern we can spot reliably (email addresses) in free text.

const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;

export function redactText(value: string): string {
  return value.replace(EMAIL, "[email]");
}

function stripQuery(url: string): string {
  const i = url.search(/[?#]/);
  return i === -1 ? url : url.slice(0, i);
}

export function scrubEvent(event: ErrorEvent): ErrorEvent {
  delete event.user;
  delete event.server_name;
  delete event.extra;

  if (event.request) {
    const { method, url } = event.request;
    event.request = { method, url: url ? stripQuery(url) : undefined };
  }

  if (event.message) event.message = redactText(event.message);
  for (const ex of event.exception?.values ?? []) {
    if (ex.value) ex.value = redactText(ex.value);
  }

  // Breadcrumbs are rebuilt by beforeBreadcrumb; drop any that slipped in
  // another way (for example attached by a server-side integration).
  event.breadcrumbs = (event.breadcrumbs ?? [])
    .map(scrubBreadcrumb)
    .filter((b): b is Breadcrumb => b !== null);

  return event;
}

// Keep navigation and network breadcrumbs (path only). Console output and UI
// clicks can carry names or typed text, so they are dropped.
export function scrubBreadcrumb(b: Breadcrumb): Breadcrumb | null {
  const category = b.category ?? "";
  if (category === "navigation") {
    const data = b.data ?? {};
    return {
      ...b,
      data: {
        from: typeof data.from === "string" ? stripQuery(data.from) : undefined,
        to: typeof data.to === "string" ? stripQuery(data.to) : undefined,
      },
    };
  }
  if (category === "fetch" || category === "xhr") {
    const data = b.data ?? {};
    return {
      ...b,
      data: {
        method: data.method,
        status_code: data.status_code,
        url: typeof data.url === "string" ? stripQuery(data.url) : undefined,
      },
    };
  }
  return null;
}
