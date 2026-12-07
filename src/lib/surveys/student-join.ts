// The only survey that reads zip and date of birth off the student record is
// the learner intake (see backfillFromStudent). Every other survey query joins
// name and email only, so demographics are not pulled for rows that never use
// them.
const INTAKE = "bcc-learner-intake";

export function studentJoin(surveyTypes: string | string[], extra = ""): string {
  const types = Array.isArray(surveyTypes) ? surveyTypes : [surveyTypes];
  const demographics = types.includes(INTAKE) ? ", zip, date_of_birth" : "";
  return `students(first_name, last_name, email${demographics}${extra})`;
}
