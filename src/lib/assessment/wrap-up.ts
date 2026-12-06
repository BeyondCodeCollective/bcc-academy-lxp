export type CheckInState = "none" | "pending" | "done";

export type WrapUpItem = {
  key: "certificate" | "check-in";
  label: string;
  hint: string;
  href: string;
  done: boolean;
};

/**
 * What a finished learner still has to do on the course page. The certificate
 * is always done (it exists, that is why the card shows); the check-in only
 * appears for learners who answered the entry baseline.
 */
export function wrapUpItems(certificateId: string, checkIn: CheckInState): WrapUpItem[] {
  const items: WrapUpItem[] = [
    {
      key: "certificate",
      label: "Certificate of Completion",
      hint: "View, print, or share it. The link works anywhere, no login needed.",
      href: `/certificate/${certificateId}`,
      done: true,
    },
  ];
  if (checkIn !== "none") {
    items.push({
      key: "check-in",
      label: "One last check-in",
      hint: "Two quick questions, the same ones you answered when you started.",
      href: "/dashboard/assessment/exit",
      done: checkIn === "done",
    });
  }
  return items;
}

export function wrapUpRemaining(items: WrapUpItem[]): number {
  return items.filter((i) => !i.done).length;
}
