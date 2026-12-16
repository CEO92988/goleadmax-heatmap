import { z } from "zod";
import { hasPaidBusinessSearchOperator, hasPaidSearchOperator, SEARCH_OPERATOR_MESSAGE } from "./search-input";
const text = z.string().trim().min(2, "Enter at least two characters.").max(120);
const searchText = text.refine((value) => !hasPaidSearchOperator(value), SEARCH_OPERATOR_MESSAGE);
const businessText = (schema: typeof text) => schema.refine((value) => !hasPaidBusinessSearchOperator(value), SEARCH_OPERATOR_MESSAGE);
const email = z.string().trim().max(254).toLowerCase().email("Enter a valid email address.");
const phone = z
  .string()
  .trim()
  .max(32)
  .regex(/^[+() .\d-]+$/, "Use a phone number with area code.")
  .refine((s) => /^\d{7,15}$/.test(s.replace(/\D/g, "")), "Include your area code.");
export const contact = { name: text.optional(), email: email.optional(), phone: phone.optional(), state: searchText.optional() };
export const reportInput = { business: businessText(z.string().trim().min(2).max(2048)), city: searchText, keyword: searchText, ...contact };
export const leadInput = z.object({
  ...reportInput,
  business: businessText(text),
  name: text,
  email,
  phone,
  state: searchText,
  website: z.literal("").optional(),
  consent: z.literal(true, { error: "Please confirm we can use these details to prepare the report." }),
  utm_source: z.string().max(120).optional(),
  utm_medium: z.string().max(120).optional(),
  utm_campaign: z.string().max(120).optional(),
  utm_term: z.string().max(120).optional(),
  utm_content: z.string().max(120).optional(),
});
export type ReportInput = z.infer<typeof leadInput> | z.infer<z.ZodObject<typeof reportInput>>;
