import { ATTENDEE_SELECTS, type AttendeeField, type AttendeeSelectField } from "@/lib/events";

// Small pieces shared by the two steps of the BCC form.

export const FIELD =
  "h-12 w-full border border-black bg-white px-3 text-base text-ink placeholder:text-ink-faint focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1d59ff]";
export const LABEL = "mb-1.5 block text-sm font-medium text-ink";
export const CTA =
  "flex h-12 w-full items-center justify-center px-6 text-sm font-bold disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1d59ff]";
export const FOCUS = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1d59ff]";

export const SELECT_LABELS: Record<AttendeeSelectField, string> = {
  grade: "Current grade",
  school_type: "School type",
  gender: "Gender",
  race_ethnicity: "Race / ethnicity",
  tshirt_size: "T-shirt size",
  experience_level: "Coding experience",
  eligibility: "Support eligibility",
};

export function Text({ id, label, value, onChange, type = "text", required, autoComplete }: { id: string; label: string; value: string; onChange: (v: string) => void; type?: string; required?: boolean; autoComplete?: string }) {
  return (
    <div>
      <label htmlFor={id} className={LABEL}>{label}</label>
      <input id={id} type={type} required={required} autoComplete={autoComplete} maxLength={200} value={value} onChange={(e) => onChange(e.target.value)} className={FIELD} />
    </div>
  );
}

export function Select({ id, field, value, onChange }: { id: string; field: AttendeeSelectField; value: string; onChange: (key: AttendeeField, value: string) => void }) {
  return (
    <div>
      <label htmlFor={id} className={LABEL}>{SELECT_LABELS[field]}</label>
      <select id={id} value={value} onChange={(e) => onChange(field, e.target.value)} className={FIELD}>
        <option value="">Select one</option>
        {ATTENDEE_SELECTS[field].map((o) => (
          <option key={o} value={o}>{o}</option>
        ))}
      </select>
    </div>
  );
}
