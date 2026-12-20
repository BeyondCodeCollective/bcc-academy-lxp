// Which home /dashboard shows before the learner and admin branches. On BCC hosts there is no
// separate staff home: staff and students share the learner dashboard (staff get a recordings
// section there), and admins keep the admin home. Elsewhere, non-admin staff on an umbrella
// program, or anyone previewing Lunch & Learns, get the old Lunch & Learns hub.
export function usesLunchLearnHub(opts: {
  onBccHost: boolean;
  isAdmin: boolean;
  isStaff: boolean;
  isUmbrellaProgram: boolean;
  previewingLunchLearns: boolean;
}): boolean {
  if (opts.onBccHost) return false;
  return opts.previewingLunchLearns || (!opts.isAdmin && opts.isStaff && opts.isUmbrellaProgram);
}

// Admins land on the admin home on every host, same as BGC. On BCC hosts the avatar menu's
// "Learner view" link (`/dashboard?view=learner`) opts into the learner dashboard instead.
export function sendsAdminHome(opts: {
  isAdmin: boolean;
  previewingCourse: boolean;
  onBccHost: boolean;
  view?: string;
}): boolean {
  if (!opts.isAdmin || opts.previewingCourse) return false;
  return !(opts.onBccHost && opts.view === "learner");
}
