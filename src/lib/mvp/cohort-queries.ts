// Cohort metadata is not a historical roster or a source of course metrics.
export type MvpLinkedCohort = {
  id: string;
  name: string;
  startDate: string | null;
  endDate: string | null;
};
