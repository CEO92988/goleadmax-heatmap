import { z } from "zod";
const text = z.string().trim().min(2, "Enter at least two characters.").max(120);
const email = z.string().trim().max(254).toLowerCase().email("Enter a valid email address.");
const phone = z
  .string()
  .trim()
  .max(32)
  .regex(/^[+() .\d-]+$/, "Use a phone number with area code.")
  .refine((s) => /^\d{7,15}$/.test(s.replace(/\D/g, "")), "Include your area code.");
export const contact = { name: text.optional(), email: email.optional(), phone: phone.optional(), state: text.optional() };
export const reportInput = { business: z.string().trim().min(2).max(2048), city: text, keyword: text, ...contact };
export const leadInput = z.object({
  ...reportInput,
  business: text,
  name: text,
  email,
  phone,
  state: text,
  website: z.literal("").optional(),
  consent: z.literal(true, { error: "Please confirm we can use these details to prepare the report." }),
  utm_source: z.string().max(120).optional(),
  utm_medium: z.string().max(120).optional(),
  utm_campaign: z.string().max(120).optional(),
  utm_term: z.string().max(120).optional(),
  utm_content: z.string().max(120).optional(),
});
export type ReportInput = z.infer<typeof leadInput> | z.infer<z.ZodObject<typeof reportInput>>;
