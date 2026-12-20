import { z } from "zod";

const quote = z.string().nullish().transform((q) => q ?? "");
const condition = <T extends z.ZodTypeAny>(value: T) => z.object({ value, quote }).nullish();
const flag = condition(z.boolean());

export const extractionSchema = z.object({
  is_scholarship: z.boolean(),
  open_to_engineering: z.boolean(),
  name: z.string().max(300),
  provider: z.string().max(300),
  amount: z.string().max(500).nullish(),
  application_link: z.string().max(1000).nullish(),
  deadline: z.object({ date: z.string().nullish(), quote }).nullish(),
  conditions: z.object({
    state: condition(z.array(z.string()).min(1)),
    courses: condition(z.array(z.string()).min(1)),
    years: condition(z.array(z.number().int()).min(1)),
    min_cgpa: condition(z.number()),
    min_class12: z
      .object({ value: z.number(), quote, basis: z.enum(["percentage", "percentile"]).nullish().catch(null) })
      .nullish(),
    max_family_income: condition(z.number().positive()),
    categories: condition(z.array(z.string()).min(1)),
    gender: condition(z.enum(["female", "male"])),
    first_graduate: flag,
    govt_school: flag,
    disability: flag,
    orphan_or_lost_parent: flag,
    hostel: flag,
  }),
  other_conditions: z.array(z.object({ text: z.string().max(1000), quote })).nullish(),
});

export type Extraction = z.infer<typeof extractionSchema>;
