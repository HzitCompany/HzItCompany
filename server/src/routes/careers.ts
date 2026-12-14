import { Router } from "express";
import { z } from "zod";
import crypto from "crypto";

import { env } from "../lib/env.js";
import { query } from "../lib/db.js";
import { requireAuth, type AuthedRequest } from "../middleware/auth.js";
import { HttpError } from "../middleware/errorHandler.js";
import { getResumesBucketId, getSupabaseAdmin } from "../lib/supabase.js";
import { getSchemaStatus } from "../lib/schema.js";
import { sanitizePlainText } from "../lib/sanitize.js";
import { type CareerFormField, type CareerFormRole, validateAndSanitizeCustomAnswers } from "../lib/careerForms.js";

export const careersRouter = Router();

const allowedDocumentMimeTypes = new Set([
  "application/pdf",
  "application/msword",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
]);

const allowedAttachmentMimeTypes = new Set([
  ...allowedDocumentMimeTypes,
  "image/png",
  "image/jpeg",
  "image/webp"
]);

function fileExtensionForMime(mime: string) {
  switch (mime) {
    case "application/pdf":
      return "pdf";
    case "application/msword":
      return "doc";
    case "application/vnd.openxmlformats-officedocument.wordprocessingml.document":
      return "docx";
    case "image/png":
      return "png";
    case "image/jpeg":
      return "jpg";
    case "image/webp":
      return "webp";
    default:
      return undefined;
  }
}

function safeBaseName(input: string) {
  const base = input.split("/").pop()?.split("\\").pop() ?? "file";
  const noExt = base.replace(/\.[^.]+$/, "");
  const cleaned = noExt
    .replace(/[^a-zA-Z0-9._-]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^[-.]+|[-.]+$/g, "")
    .slice(0, 60);
  return cleaned || "file";
}

// Public: List all live career forms
careersRouter.get("/forms", async (_req, res, next) => {
  try {
    const rows = await query<{
      id: number;
      created_at: string;
      updated_at: string;
      title: string;
      slug: string;
      department: string | null;
      employment_type: string | null;
      location: string | null;
      description: string | null;
      is_live: boolean;
      deadline: string | null;
      roles: CareerFormRole[];
      fields: CareerFormField[];
    }>(
      [
        "select id, created_at, updated_at, title, slug, department, employment_type, location, description, is_live, deadline, roles, fields",
        "from career_forms",
        "where is_live = true",
        "order by created_at desc"
      ].join("\n")
    );

    return res.json({ ok: true, items: rows });
  } catch (err) {
    return next(err);
  }
});

// Public: Get a single live career form by id or slug
careersRouter.get("/forms/:idOrSlug", async (req, res, next) => {
  try {
    const param = String(req.params.idOrSlug ?? "").trim();
    if (!param) return res.status(400).json({ ok: false, error: "Invalid form identifier" });

    const isNumeric = /^\d+$/.test(param);
    const rows = await query(
      [
        "select id, created_at, updated_at, title, slug, department, employment_type, location, description, is_live, deadline, roles, fields",
        "from career_forms",
        isNumeric ? "where id = $1 and is_live = true" : "where slug = $1 and is_live = true",
        "limit 1"
      ].join("\n"),
      [isNumeric ? Number(param) : param]
    );

    const form = rows[0];
    if (!form) return res.status(404).json({ ok: false, error: "Career form not found or no longer active" });

    return res.json({ ok: true, form });
  } catch (err) {
    return next(err);
  }
});

// Authenticated user's own career applications only (strictly scoped by supabase_uid)
careersRouter.get("/my-applications", requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    if (!req.user?.id) throw new HttpError(401, "Unauthorized", true);

    const rows = await query<{
      id: number;
      created_at: string;
      form_id: number | null;
      form_title: string | null;
      position: string;
      status: string;
    }>(
      [
        "select id, created_at, form_id, form_title, position, status",
        "from career_applications",
        "where supabase_uid = $1",
        "order by created_at desc",
        "limit 100"
      ].join("\n"),
      [req.user.id]
    );

    return res.json({ ok: true, items: rows });
  } catch (err) {
    return next(err);
  }
});

const createUploadUrlSchema = z
  .object({
    kind: z.enum(["resume", "cv", "attachment"]),
    fileName: z.string().min(1).max(200),
    fileType: z.string().min(1).max(120),
    fileSize: z.coerce.number().int().positive()
  })
  .strict();

careersRouter.post("/upload-url", requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    const parsed = createUploadUrlSchema.safeParse(req.body);
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      const field = issue?.path?.length ? issue.path.join(".") : "payload";
      return res.status(400).json({
        ok: false,
        error: `Invalid upload request (${field}: ${issue?.message ?? "check file details"})`,
        details: parsed.error.flatten()
      });
    }

    const userId = req.user?.sub;
    if (!Number.isFinite(userId)) throw new HttpError(401, "Unauthorized", true);

    const { fileName, fileType, fileSize, kind } = parsed.data;

    const allowed = kind === "attachment" ? allowedAttachmentMimeTypes : allowedDocumentMimeTypes;
    if (!allowed.has(fileType)) {
      throw new HttpError(
        400,
        kind === "attachment"
          ? "Unsupported file type. Upload PDF, DOC, DOCX, PNG, JPG, or WEBP."
          : "Unsupported file type. Upload PDF, DOC, or DOCX.",
        true
      );
    }

    if (fileSize > env.CAREER_UPLOAD_MAX_BYTES) {
      throw new HttpError(400, `File too large. Max size is ${Math.floor(env.CAREER_UPLOAD_MAX_BYTES / (1024 * 1024))}MB.`, true);
    }

    const ext = fileExtensionForMime(fileType);
    if (!ext) throw new HttpError(400, "Unsupported file type.", true);

    const now = new Date();
    const yyyy = String(now.getUTCFullYear());
    const mm = String(now.getUTCMonth() + 1).padStart(2, "0");
    const dd = String(now.getUTCDate()).padStart(2, "0");

    const rand = crypto.randomBytes(12).toString("hex");
    const base = safeBaseName(fileName);

    const path = `career/${userId}/${yyyy}-${mm}-${dd}/${kind}-${base}-${rand}.${ext}`;

    const supabase = getSupabaseAdmin();
    const bucket = getResumesBucketId();

    const { data, error } = await supabase.storage.from(bucket).createSignedUploadUrl(path);
    if (error || !data) {
      throw new HttpError(502, "Failed to create upload URL. Check Supabase Storage configuration.", true);
    }

    return res.json({ ok: true, bucket, path: data.path, token: data.token, signedUrl: data.signedUrl });
  } catch (err) {
    return next(err);
  }
});

const applySchema = z
  .object({
    formId: z.coerce.number().int().positive().optional(),
    selectedRole: z.string().trim().min(1).max(160).optional(),
    fullName: z.string().trim().min(2).max(120),
    email: z.string().trim().email().max(254),
    phone: z.string().trim().min(8).max(30),
    position: z.string().trim().min(1).max(160).optional(),

    // Optional legacy fields
    linkedinUrl: z.string().url().max(500).optional(),
    whyHireYou: z.string().max(5000).optional(),
    message: z.string().max(5000).optional(),
    experience: z.string().max(120).optional(),
    portfolioUrl: z.string().url().max(500).optional(),

    // Mandatory Resume (file or written) & CV (file or written)
    resumeMode: z.enum(["file", "text"]).default("file"),
    resumePath: z.string().max(800).optional(),
    resumeText: z.string().max(50000).optional(),

    cvMode: z.enum(["file", "text"]).default("file"),
    cvPath: z.string().max(800).optional(),
    cvText: z.string().max(50000).optional(),

    answers: z.record(z.string(), z.unknown()).optional(),
    honeypot: z.string().max(200).optional()
  })
  .strict();

careersRouter.post("/apply", requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    const schema = await getSchemaStatus();
    if (schema.missingOptional.includes("career_applications")) {
      const rows = await query<{ careers: string | null }>("select to_regclass('public.careers') as careers");
      if (!rows[0]?.careers) {
        throw new HttpError(
          503,
          "Database schema is missing careers tables. Apply server/db/schema.sql and redeploy.",
          true
        );
      }
    }

    const parsed = applySchema.safeParse(req.body);
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      const field = issue?.path?.length ? issue.path.join(".") : "payload";
      return res.status(400).json({
        ok: false,
        error: `Invalid request (${field}: ${issue?.message ?? "check your inputs"})`,
        details: parsed.error.flatten()
      });
    }

    const userId = req.user?.sub;
    const supabaseUid = req.user?.id ?? null;
    if (!Number.isFinite(userId) || !supabaseUid) throw new HttpError(401, "Unauthorized", true);

    // Quietly accept honeypot submissions.
    if (parsed.data.honeypot && parsed.data.honeypot.trim().length > 0) {
      return res.json({ ok: true });
    }

    // Rate limit per authenticated user: max 10 applications per hour
    const recent = await query<{ count: string }>(
      "select count(*)::text as count from career_applications where supabase_uid = $1 and created_at > now() - interval '1 hour'",
      [supabaseUid]
    );
    if (Number(recent[0]?.count ?? 0) >= 10) {
      throw new HttpError(429, "Too many applications submitted recently. Please try again later.", true);
    }

    const cleanFullName = sanitizePlainText(parsed.data.fullName);
    const cleanPhone = sanitizePlainText(parsed.data.phone);
    const email = parsed.data.email.trim().toLowerCase();

    if (cleanFullName.length < 2) throw new HttpError(400, "Full name is required", true);
    if (cleanPhone.length < 8) throw new HttpError(400, "Valid phone number is required", true);

    const allowedPrefix = `career/${userId}/`;

    // Resolve custom form if formId is supplied (authoritative server-side lookup)
    let formId: number | null = null;
    let formTitle: string | null = null;
    let resolvedPosition = parsed.data.position ? sanitizePlainText(parsed.data.position) : "";
    let selectedDepartment: string | null = null;
    let customAnswers: Record<string, { label: string; value: string | boolean | string[]; filePath?: string }> = {};

    if (parsed.data.formId) {
      const formRows = await query<{
        id: number;
        title: string;
        is_live: boolean;
        deadline: string | null;
        roles: CareerFormRole[];
        fields: CareerFormField[];
      }>(
        "select id, title, is_live, deadline, roles, fields from career_forms where id = $1 limit 1",
        [parsed.data.formId]
      );
      const form = formRows[0];
      if (!form || !form.is_live) {
        throw new HttpError(404, "This career form is not live or no longer accepting applications.", true);
      }
      if (form.deadline && new Date(form.deadline).getTime() < Date.now()) {
        throw new HttpError(400, "The application deadline for this form has passed.", true);
      }

      formId = form.id;
      formTitle = form.title;

      const activeRoles = Array.isArray(form.roles) ? form.roles.filter((r) => r && r.isActive) : [];
      if (activeRoles.length > 0) {
        const requestedRole = sanitizePlainText(parsed.data.selectedRole ?? parsed.data.position ?? "");
        const matchedRole = activeRoles.find(
          (r) => r.title.toLowerCase() === requestedRole.toLowerCase() || r.id === requestedRole
        );
        if (!matchedRole) {
          throw new HttpError(400, "Please select a valid job role from the dropdown.", true);
        }
        resolvedPosition = matchedRole.title;
        selectedDepartment = matchedRole.department ?? null;
      } else {
        resolvedPosition = form.title;
      }

      const fields = Array.isArray(form.fields) ? form.fields : [];
      const validatedAnswers = validateAndSanitizeCustomAnswers(fields, parsed.data.answers, allowedPrefix);
      if (!validatedAnswers.ok) {
        throw new HttpError(400, validatedAnswers.error, true);
      }
      customAnswers = validatedAnswers.answers;
    } else if (!resolvedPosition) {
      throw new HttpError(400, "Please select a career form or position.", true);
    }

    // Validate mandatory Resume (file OR written text) and CV (file OR written text)
    let finalResumePath: string | null = null;
    let finalResumeText: string | null = null;
    if (parsed.data.resumeMode === "text") {
      const text = sanitizePlainText(parsed.data.resumeText ?? "");
      if (text.length < 20) {
        throw new HttpError(400, "Resume text is required (minimum 20 characters) or upload a Resume file.", true);
      }
      finalResumeText = text;
    } else {
      const path = parsed.data.resumePath?.trim();
      if (!path) throw new HttpError(400, "Resume file is required (or switch to written resume).", true);
      if (!path.startsWith(allowedPrefix) || path.includes("..")) {
        throw new HttpError(400, "Invalid resume upload path", true);
      }
      finalResumePath = path;
    }

    let finalCvPath: string | null = null;
    let finalCvText: string | null = null;
    if (parsed.data.cvMode === "text") {
      const text = sanitizePlainText(parsed.data.cvText ?? "");
      if (text.length < 20) {
        throw new HttpError(400, "Written CV is required (minimum 20 characters) or upload a CV PDF/DOCX file.", true);
      }
      finalCvText = text;
    } else {
      const path = parsed.data.cvPath?.trim();
      if (!path) throw new HttpError(400, "CV file is required (or switch to written CV).", true);
      if (!path.startsWith(allowedPrefix) || path.includes("..")) {
        throw new HttpError(400, "Invalid CV upload path", true);
      }
      finalCvPath = path;
    }

    await query(
      "update users set email = coalesce(email, $1), name = coalesce(name, $2) where id = $3",
      [email, cleanFullName, userId]
    );

    const submissionData = {
      formId,
      formTitle: formTitle ?? resolvedPosition,
      role: formTitle ?? resolvedPosition,
      fullName: cleanFullName,
      email,
      phone: cleanPhone,
      position: resolvedPosition,
      resumeMode: parsed.data.resumeMode,
      resumePath: finalResumePath,
      hasWrittenResume: Boolean(finalResumeText),
      cvMode: parsed.data.cvMode,
      cvPath: finalCvPath,
      hasWrittenCv: Boolean(finalCvText),
      answers: customAnswers,
      message: parsed.data.message ? sanitizePlainText(parsed.data.message) : null
    };

    const submissionRows = await query<{ id: number }>(
      "insert into submissions (user_id, supabase_uid, type, data) values ($1,$2,'career',$3) returning id",
      [userId, supabaseUid, submissionData]
    );

    const submissionId = submissionRows[0]?.id;

    const appRows = await query<{ id: number }>(
      [
        "insert into career_applications (",
        "  user_id, supabase_uid, submission_id, form_id, form_title,",
        "  full_name, email, phone, position, message,",
        "  resume_path, cv_path, resume_text, cv_text, status, metadata, answers",
        ") values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,'new',$15,$16)",
        "returning id"
      ].join("\n"),
      [
        userId,
        supabaseUid,
        submissionId ?? null,
        formId,
        formTitle ?? resolvedPosition,
        cleanFullName,
        email,
        cleanPhone,
        resolvedPosition,
        parsed.data.message ? sanitizePlainText(parsed.data.message) : null,
        finalResumePath,
        finalCvPath,
        finalResumeText,
        finalCvText,
        {
          experience: parsed.data.experience ? sanitizePlainText(parsed.data.experience) : null,
          portfolioUrl: parsed.data.portfolioUrl ?? null,
          linkedinUrl: parsed.data.linkedinUrl ?? null,
          whyHireYou: parsed.data.whyHireYou ? sanitizePlainText(parsed.data.whyHireYou) : null,
          selectedDepartment
        },
        customAnswers
      ]
    );
    const applicationId = appRows[0]?.id;

    if (submissionId && applicationId) {
      await query(
        "update submissions set data = jsonb_set(data, '{applicationId}', to_jsonb($1::bigint), true) where id = $2",
        [applicationId, submissionId]
      ).catch(() => undefined);
    }

    if (formId && supabaseUid) {
      await query(
        "delete from career_form_drafts where supabase_uid = $1 and form_id = $2",
        [supabaseUid, formId]
      ).catch(() => undefined);
    }

    return res.json({ ok: true, id: applicationId });
  } catch (err) {
    return next(err);
  }
});

const upsertDraftSchema = z
  .object({
    selectedRole: z.string().max(160).optional(),
    fullName: z.string().max(120).optional(),
    email: z.string().max(254).optional(),
    phone: z.string().max(30).optional(),
    message: z.string().max(5000).optional(),
    resumeMode: z.enum(["file", "text"]).optional(),
    resumeText: z.string().max(50000).optional(),
    resumePath: z.string().max(800).optional(),
    resumeFileName: z.string().max(240).optional(),
    cvMode: z.enum(["file", "text"]).optional(),
    cvText: z.string().max(50000).optional(),
    cvPath: z.string().max(800).optional(),
    cvFileName: z.string().max(240).optional(),
    answers: z.record(z.string(), z.unknown()).optional(),
    attachmentMeta: z
      .record(
        z.string(),
        z.object({
          path: z.string().max(800).optional(),
          fileName: z.string().max(240)
        })
      )
      .optional(),
    filledCount: z.coerce.number().int().min(0).max(500).optional(),
    totalCount: z.coerce.number().int().min(0).max(500).optional()
  })
  .strict();

// Authed: List all active incomplete career form drafts for the current user (kept >= 5 days; default 7 days)
careersRouter.get("/drafts", requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    if (!req.user?.id) throw new HttpError(401, "Unauthorized", true);
    await getSchemaStatus();

    await query("delete from career_form_drafts where expires_at < now()").catch(() => undefined);

    const rows = await query<{
      id: number;
      created_at: string;
      updated_at: string;
      expires_at: string;
      form_id: number;
      form_title: string;
      form_slug: string | null;
      is_live: boolean | null;
      draft_data: Record<string, unknown>;
    }>(
      [
        "select d.id, d.created_at, d.updated_at, d.expires_at, d.form_id,",
        "       coalesce(cf.title, d.form_title) as form_title,",
        "       coalesce(cf.slug, d.form_slug) as form_slug,",
        "       cf.is_live, d.draft_data",
        "from career_form_drafts d",
        "left join career_forms cf on cf.id = d.form_id",
        "where d.supabase_uid = $1 and d.expires_at >= now()",
        "order by d.updated_at desc",
        "limit 50"
      ].join("\n"),
      [req.user.id]
    );

    return res.json({ ok: true, items: rows });
  } catch (err) {
    return next(err);
  }
});

// Authed: Fetch saved draft for a specific form
careersRouter.get("/drafts/:formId", requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    if (!req.user?.id) throw new HttpError(401, "Unauthorized", true);
    const formId = Number(req.params.formId);
    if (!Number.isFinite(formId) || formId <= 0) {
      return res.status(400).json({ ok: false, error: "Invalid form ID" });
    }

    const rows = await query<{
      id: number;
      created_at: string;
      updated_at: string;
      expires_at: string;
      form_id: number;
      form_title: string;
      form_slug: string | null;
      draft_data: Record<string, unknown>;
    }>(
      `select id, created_at, updated_at, expires_at, form_id, form_title, form_slug, draft_data
       from career_form_drafts
       where supabase_uid = $1 and form_id = $2 and expires_at >= now()
       limit 1`,
      [req.user.id, formId]
    );

    return res.json({ ok: true, draft: rows[0] ?? null });
  } catch (err) {
    return next(err);
  }
});

// Authed: Upsert (auto-backup) incomplete career form draft (retains for 7 days >= 5 days)
careersRouter.put("/drafts/:formId", requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    const userId = req.user?.sub ?? null;
    const supabaseUid = req.user?.id;
    if (!supabaseUid) throw new HttpError(401, "Unauthorized", true);

    const formId = Number(req.params.formId);
    if (!Number.isFinite(formId) || formId <= 0) {
      return res.status(400).json({ ok: false, error: "Invalid form ID" });
    }

    const parsed = upsertDraftSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ ok: false, error: "Invalid draft payload" });
    }

    const formRows = await query<{ id: number; title: string; slug: string }>(
      "select id, title, slug from career_forms where id = $1 limit 1",
      [formId]
    );
    const form = formRows[0];
    if (!form) {
      return res.status(404).json({ ok: false, error: "Career form not found" });
    }

    // Security check: ensure any stored paths inside draft belong strictly to this user
    const allowedPrefix = userId ? `career/${userId}/` : "";
    const d = { ...parsed.data };
    if (d.resumePath && (!allowedPrefix || !d.resumePath.startsWith(allowedPrefix) || d.resumePath.includes(".."))) {
      delete d.resumePath;
      delete d.resumeFileName;
    }
    if (d.cvPath && (!allowedPrefix || !d.cvPath.startsWith(allowedPrefix) || d.cvPath.includes(".."))) {
      delete d.cvPath;
      delete d.cvFileName;
    }

    const savedRows = await query<{ updated_at: string; expires_at: string }>(
      `insert into career_form_drafts (
         supabase_uid, user_id, form_id, form_title, form_slug, draft_data, updated_at, expires_at
       ) values ($1, $2, $3, $4, $5, $6::jsonb, now(), now() + interval '7 days')
       on conflict (supabase_uid, form_id) do update
       set user_id = coalesce(excluded.user_id, career_form_drafts.user_id),
           form_title = excluded.form_title,
           form_slug = excluded.form_slug,
           draft_data = excluded.draft_data,
           updated_at = now(),
           expires_at = now() + interval '7 days'
       returning updated_at, expires_at`,
      [supabaseUid, userId, form.id, form.title, form.slug, JSON.stringify(d)]
    );

    return res.json({
      ok: true,
      updatedAt: savedRows[0]?.updated_at,
      expiresAt: savedRows[0]?.expires_at
    });
  } catch (err) {
    return next(err);
  }
});

// Authed: Discard a saved draft
careersRouter.delete("/drafts/:formId", requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    if (!req.user?.id) throw new HttpError(401, "Unauthorized", true);
    const formId = Number(req.params.formId);
    if (!Number.isFinite(formId) || formId <= 0) {
      return res.status(400).json({ ok: false, error: "Invalid form ID" });
    }

    await query("delete from career_form_drafts where supabase_uid = $1 and form_id = $2", [
      req.user.id,
      formId
    ]);

    return res.json({ ok: true });
  } catch (err) {
    return next(err);
  }
});
