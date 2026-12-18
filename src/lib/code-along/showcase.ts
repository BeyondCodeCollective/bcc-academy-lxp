// The one list behind the "Apps the team has finished" section on /code-along/submit.
// To add an app (the team's or, later, a learner's), add one object to SHOWCASE_APPS.
// Never invent names or screenshots: an entry with an empty `name` is a placeholder and is
// not shown. The whole section stays hidden until at least one real entry exists.

export type ShowcaseApp = {
  name: string;
  /** One line on what the app does. */
  blurb: string;
  /** Path under /public (for example "/code-along/showcase/late-night-loops.png"). Optional. */
  image?: string;
  /** Alt text for the image. Required when `image` is set. */
  imageAlt?: string;
  /** Link to the code or a recording. Optional, https only. */
  href?: string;
  /** Who built it, for example "The BCC team" or a learner's first name. */
  by?: string;
};

// Three empty slots for the team's finished apps, waiting on the real names.
export const SHOWCASE_APPS: ShowcaseApp[] = [
  { name: "", blurb: "" },
  { name: "", blurb: "" },
  { name: "", blurb: "" },
];

export function realShowcaseApps(list: ShowcaseApp[] = SHOWCASE_APPS): ShowcaseApp[] {
  return list.filter((a) => a.name.trim() !== "");
}
