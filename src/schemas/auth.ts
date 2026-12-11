import { z } from "zod";

export function normalizeIndianPhone(input?: string | null): string {
  const digits = String(input || "").replace(/\D/g, "");
  if (digits.length === 12 && digits.startsWith("91")) {
    return digits.slice(2);
  }
  if (digits.length === 11 && digits.startsWith("0")) {
    return digits.slice(1);
  }
  if (digits.length > 10) {
    return digits.slice(-10);
  }
  return digits;
}

export const LoginSchema = z
  .object({
    phone: z.string().optional(),
    email: z.string().optional(),
    identifier: z.string().optional(),
    password: z.string().min(6),
  })
  .refine(
    (d) => Boolean((d.phone || d.identifier || d.email || "").trim()),
    "Mobile number or email is required",
  );

export const RegisterSchema = z.object({
  name: z.string().min(2),
  phone: z
    .string()
    .transform((v) => normalizeIndianPhone(v))
    .refine((v) => /^\d{10}$/.test(v), "Please enter a valid 10-digit mobile number"),
  email: z
    .string()
    .trim()
    .optional()
    .or(z.literal(""))
    .refine((v) => !v || z.string().email().safeParse(v).success, "Invalid email address"),
  password: z.string().min(6),
});
