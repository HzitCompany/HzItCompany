import { z } from "zod";
import { sanitizePlainText } from "./sanitize.js";

export const careerFieldTypeSchema = z.enum([
  "text",
  "textarea",
  "select",
  "radio",
  "checkbox",
  "checkboxes",
  "number",
  "url",
  "date",
  "scale",
  "file",
  "section",
]);

export const careerFieldSchema = z
  .object({
    id: z.string().min(1).max(80),
    label: z.string().min(1).max(200),
    type: careerFieldTypeSchema,
    required: z.boolean().default(false),
    placeholder: z.string().max(240).optional(),
    helpText: z.string().max(400).optional(),
    options: z.array(z.string().min(1).max(160)).max(60).optional(),
  })
  .strict();

export type CareerFormField = z.infer<typeof careerFieldSchema>;

export const careerRoleSchema = z
  .object({
    id: z.string().min(1).max(80),
    title: z.string().min(1).max(160),
    department: z.string().max(120).optional(),
    vacancies: z.coerce.number().int().min(1).max(999).default(1),
    isActive: z.boolean().default(true),
  })
  .strict();

export type CareerFormRole = z.infer<typeof careerRoleSchema>;

export const upsertCareerFormSchema = z
  .object({
    title: z.string().min(2).max(140),
    department: z.string().max(100).optional().nullable(),
    employmentType: z.string().max(80).optional().nullable(),
    location: z.string().max(120).optional().nullable(),
    description: z.string().max(4000).optional().nullable(),
    isLive: z.boolean().default(true),
    deadline: z.string().datetime({ offset: true }).optional().nullable().or(z.literal("")),
    roles: z.array(careerRoleSchema).max(200).default([]),
    fields: z.array(careerFieldSchema).max(60).default([]),
  })
  .strict();

export function slugifyTitle(title: string): string {
  const base = title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 64);
  return base || "career-role";
}

export function sanitizeRoleDefinitions(roles: CareerFormRole[]): CareerFormRole[] {
  const seenIds = new Set<string>();
  return roles
    .map((r, idx) => {
      const title = sanitizePlainText(r.title);
      if (!title) return null;
      const cleanId =
        r.id
          .trim()
          .replace(/[^a-zA-Z0-9_-]+/g, "_")
          .slice(0, 60) || `role_${idx + 1}`;
      const uniqueId = seenIds.has(cleanId) ? `${cleanId}_${idx + 1}` : cleanId;
      seenIds.add(uniqueId);
      return {
        id: uniqueId,
        title,
        department: r.department ? sanitizePlainText(r.department) : undefined,
        vacancies: Number.isFinite(r.vacancies) && r.vacancies >= 1 ? Math.floor(r.vacancies) : 1,
        isActive: Boolean(r.isActive),
      };
    })
    .filter((r): r is NonNullable<typeof r> => r !== null);
}

export function sanitizeFieldDefinitions(fields: CareerFormField[]): CareerFormField[] {
  const seenIds = new Set<string>();
  return fields.map((f, idx) => {
    const cleanId =
      f.id
        .trim()
        .replace(/[^a-zA-Z0-9_-]+/g, "_")
        .slice(0, 60) || `field_${idx + 1}`;
    const uniqueId = seenIds.has(cleanId) ? `${cleanId}_${idx + 1}` : cleanId;
    seenIds.add(uniqueId);

    const needsOptions = f.type === "select" || f.type === "radio" || f.type === "checkboxes";
    const options = needsOptions
      ? (f.options ?? []).map((o) => sanitizePlainText(o)).filter(Boolean)
      : undefined;

    return {
      id: uniqueId,
      label: sanitizePlainText(f.label),
      type: f.type,
      required: f.type === "section" ? false : Boolean(f.required),
      placeholder: f.placeholder ? sanitizePlainText(f.placeholder) : undefined,
      helpText: f.helpText ? sanitizePlainText(f.helpText) : undefined,
      options,
    };
  });
}

export function validateAndSanitizeCustomAnswers(
  fields: CareerFormField[],
  rawAnswers: Record<string, unknown> | undefined,
  allowedFilePrefix?: string
):
  | { ok: true; answers: Record<string, { label: string; value: string | boolean | string[]; filePath?: string }> }
  | { ok: false; error: string } {
  const input = rawAnswers ?? {};
  const result: Record<string, { label: string; value: string | boolean | string[]; filePath?: string }> = {};

  for (const field of fields) {
    if (field.type === "section") continue;

    const raw = input[field.id];

    if (field.type === "file") {
      const pathStr = typeof raw === "string" ? raw.trim() : "";
      if (field.required && !pathStr) {
        return { ok: false, error: `Please upload a file for "${field.label}".` };
      }
      if (pathStr) {
        if (pathStr.includes("..") || (allowedFilePrefix && !pathStr.startsWith(allowedFilePrefix))) {
          return { ok: false, error: `Invalid file path for "${field.label}".` };
        }
        result[field.id] = { label: field.label, value: pathStr, filePath: pathStr };
      }
      continue;
    }

    if (field.type === "checkbox") {
      const checked = raw === true || raw === "true" || raw === "yes" || raw === "1";
      if (field.required && !checked) {
        return { ok: false, error: `"${field.label}" is required.` };
      }
      result[field.id] = { label: field.label, value: checked };
      continue;
    }

    if (field.type === "checkboxes") {
      const arr = Array.isArray(raw)
        ? raw
            .map((v) => (typeof v === "string" ? sanitizePlainText(v) : ""))
            .filter(Boolean)
        : [];
      const validArr = field.options?.length ? arr.filter((item) => field.options!.includes(item)) : arr;
      if (field.required && validArr.length === 0) {
        return { ok: false, error: `Please select at least one option for "${field.label}".` };
      }
      if (validArr.length > 0 || field.required) {
        result[field.id] = { label: field.label, value: validArr };
      }
      continue;
    }

    const str = typeof raw === "string" ? sanitizePlainText(raw) : typeof raw === "number" ? String(raw) : "";
    if (field.required && !str) {
      return { ok: false, error: `"${field.label}" is required.` };
    }

    if (str) {
      if (str.length > 5000) {
        return { ok: false, error: `"${field.label}" is too long (max 5000 characters).` };
      }
      if (field.type === "url" && !/^https?:\/\//i.test(str)) {
        return { ok: false, error: `"${field.label}" must be a valid http:// or https:// URL.` };
      }
      if (field.type === "number" && !Number.isFinite(Number(str))) {
        return { ok: false, error: `"${field.label}" must be a valid number.` };
      }
      if (field.type === "scale") {
        const n = Number(str);
        if (!Number.isInteger(n) || n < 1 || n > 5) {
          return { ok: false, error: `"${field.label}" rating must be between 1 and 5.` };
        }
      }
      if ((field.type === "select" || field.type === "radio") && field.options?.length) {
        if (!field.options.includes(str)) {
          return { ok: false, error: `Invalid option selected for "${field.label}".` };
        }
      }
    }

    if (str || field.required) {
      result[field.id] = { label: field.label, value: str };
    }
  }

  return { ok: true, answers: result };
}
