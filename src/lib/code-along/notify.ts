// Who hears what about a Code Along app submission. Pure: the copy and the "should this status
// change send an email" rule live here so they can be tested; src/lib/email.ts only renders them.

export type CodeAlongEmailKind = "received" | "received-guardian" | "reviewed" | "featured" | "featured-guardian";

export type CodeAlongEmailInput = { firstName: string; appName: string };
export type CodeAlongEmailCopy = { subject: string; paragraphs: string[]; cta: { label: string; href: string } | null };

const LIBRARY = "https://learn.wearebcc.org/library/code-along-music";
const SUPPORT = "programs@wearebcc.org";

/** First word of the name they typed, for "Hi Maya". Empty when there is nothing to use. */
export function firstNameOf(name: string): string {
  return name.trim().split(/\s+/)[0] ?? "";
}

export function codeAlongEmailCopy(kind: CodeAlongEmailKind, { firstName, appName }: CodeAlongEmailInput): CodeAlongEmailCopy {
  const hi = firstName ? `Hi ${firstName},` : "Hi,";
  const who = firstName || "Your young person";
  switch (kind) {
    case "received":
      return {
        subject: `We got your app: ${appName}`,
        paragraphs: [
          hi,
          `We received ${appName}. Someone on the BCC team will take a look. We do not show anyone's app publicly without asking first.`,
          `While you wait, the episodes are always free in the Library.`,
        ],
        cta: { label: "Back to the episodes", href: LIBRARY },
      };
    case "received-guardian":
      return {
        subject: `${who} shared an app with Beyond Code Collective`,
        paragraphs: [
          "Hello,",
          `${who} built an app called ${appName} while following our Code Along music series and sent it to the Beyond Code Collective team. They gave this email address as their parent or guardian.`,
          `Nothing is shared publicly without asking you first. If you did not expect this, or you want the submission removed, reply to this email or write to ${SUPPORT}.`,
        ],
        cta: null,
      };
    case "reviewed":
      return {
        subject: `The BCC team looked at ${appName}`,
        paragraphs: [
          hi,
          `Someone on the BCC team has been through ${appName}. Thank you for sending it in. Nice work finishing a build.`,
          `Keep going with the next episode when you are ready.`,
        ],
        cta: { label: "Back to the episodes", href: LIBRARY },
      };
    case "featured":
      return {
        subject: `We would like to feature ${appName}`,
        paragraphs: [
          hi,
          `The BCC team picked ${appName} as one we would like to feature. When it goes up it will show your first name and the app name, nothing else.`,
          `Before anything is posted we will check with you, and with your parent or guardian if you are under 18. Reply to this email if you have questions, or if you have changed your mind.`,
        ],
        cta: null,
      };
    case "featured-guardian":
      return {
        subject: `We would like to feature ${who}'s app`,
        paragraphs: [
          "Hello,",
          `The Beyond Code Collective team picked ${appName}, built by ${who}, as an app we would like to feature. It would show their first name and the app name, nothing else.`,
          `Nothing will be posted until you say yes. Reply to this email to give or decline permission, or write to ${SUPPORT}.`,
        ],
        cta: null,
      };
  }
}

/**
 * Which email a status change sends to the learner: "reviewed" when it first leaves new, "featured"
 * when it moves up to featured (and they agreed to be featured), nothing for any move back down or
 * to the same status.
 */
export function reviewEmailKind(prev: string, next: string, consentFeature: boolean): "reviewed" | "featured" | null {
  if (prev === next || next === "new") return null;
  if (next === "featured") return consentFeature ? "featured" : prev === "new" ? "reviewed" : null;
  return prev === "new" ? "reviewed" : null;
}
