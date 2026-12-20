import type { Rules } from "@/lib/extract";
import { extractionSchema } from "@/lib/schema";
import type { Student } from "@/lib/students";

export const student: Student = {
  admission_no: "T001", name: "Test Student", email: "student@example.com", course: "B.E.",
  department: "CSE", year: 3, cgpa: 8.5, class12_percentile: 85, family_income: 200000,
  category: "BC", state: "Tamil Nadu", gender: "Female", first_graduate: true, govt_school: true,
  disability: false, orphan_or_lost_parent: false, hostel: true,
};

export const extraction = (over: object = {}) =>
  extractionSchema.parse({
    is_scholarship: true, open_to_engineering: true, name: "Scheme", provider: "Govt",
    conditions: {}, ...over,
  });

/** Every stated item counts as verified. */
export const rules = (over: object = {}): Rules => {
  const e = extraction(over);
  const stated = Object.entries(e.conditions).filter(([, c]) => c).map(([k]) => k);
  return { ...e, verified: [...stated, "deadline"] };
};
