import { Router } from "express";
import { z } from "zod";
import crypto from "crypto";

import { env } from "../lib/env.js";
import { query } from "../lib/db.js";
import { requireAuth, requireAdmin, type AuthedRequest } from "../middleware/auth.js";
import { HttpError } from "../middleware/errorHandler.js";
import { getResumesBucketId, getSupabaseAdmin } from "../lib/supabase.js";
import { sanitizePlainText } from "../lib/sanitize.js";
import { sanitizeFieldDefinitions, sanitizeRoleDefinitions, slugifyTitle, upsertCareerFormSchema } from "../lib/careerForms.js";

export const adminRouter = Router();

// ── Analytics / Stats ──────────────────────────────────────────────────────────
adminRouter.get("/admin/analytics", requireAuth, requireAdmin, async (_req: AuthedRequest, res, next) => {
  try {
    async function safeCount(sql: string, params: unknown[] = []): Promise<number> {
      try {
        const rows = await query<{ n: string }>(sql, params);
        return Number(rows[0]?.n ?? 0);
      } catch {
        return 0;
      }
    }

    const [
      totalUsers,
      totalSessions,
      resumeUploads,
      contactSubmissions,
      hireSubmissions,
    ] = await Promise.all([
      safeCount("select count(*) as n from profiles"), // Step 7: Use profiles count
      safeCount("select count(*) as n from auth.sessions"), // if accessible, or just 0 for now as Supabase manages sessions
      safeCount("select count(*) as n from career_applications where resume_path is not null"),
      safeCount("select count(*) as n from submissions where type = 'contact'"),
      safeCount("select count(*) as n from submissions where type = 'hire'"),
    ]);

    return res.json({
      ok: true,
      analytics: {
        totalUsers,
        activeSessions: 0, // Supabase handles sessions
        resumeUploads,
        contactSubmissions,
        hireSubmissions,
      }
    });
  } catch (err) {
    return next(err);
  }
});

// ── Summary (existing endpoint kept for backwards compatibility) ────────────────
const submissionsTypeSchema = z.enum(["contact", "hire", "career"]);
const submissionStatusSchema = z.enum(["new", "reviewing", "shortlisted", "rejected", "hired"]);

adminRouter.get("/admin/submissions", requireAuth, requireAdmin, async (req: AuthedRequest, res, next) => {
  try {
    const type = typeof req.query.type === "string" ? req.query.type : undefined;
    const q = typeof req.query.q === "string" ? req.query.q.trim() : "";
    const limitRaw = typeof req.query.limit === "string" ? Number(req.query.limit) : 200;
    const limit = Number.isFinite(limitRaw) ? Math.max(1, Math.min(500, Math.floor(limitRaw))) : 200;

    const parsedType = type ? submissionsTypeSchema.safeParse(type) : { success: true as const, data: undefined };
    if (!parsedType.success) {
      return res.status(400).json({ ok: false, error: "Invalid type" });
    }

    const rows = await query(
      [
        "select s.id, s.created_at, s.type, s.data,",
        "       coalesce(ca.status, s.data ->> 'adminStatus') as status,",
        "       coalesce(s.data ->> 'email', u.email) as user_email,",
        "       coalesce(s.data ->> 'phone', u.phone) as user_phone",
        "from submissions s",
        "left join career_applications ca on ca.submission_id = s.id",
        "left join users u on u.id = s.user_id",
        "where ($1::text is null or s.type = $1)",
        "and ($2::text = '' or s.data::text ilike ('%' || $2 || '%') or coalesce(u.email,'') ilike ('%' || $2 || '%') or coalesce(u.phone,'') ilike ('%' || $2 || '%'))",
        "order by s.created_at desc",
        "limit $3"
      ].join("\n"),
      [parsedType.data ?? null, q, limit]
    );

    return res.json({ ok: true, items: rows });
  } catch (err) {
    return next(err);
  }
});

const updateSubmissionStatusSchema = z
  .object({
    status: submissionStatusSchema
  })
  .strict();

adminRouter.patch("/admin/submissions/:id/status", requireAuth, requireAdmin, async (req: AuthedRequest, res, next) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isFinite(id)) return res.status(400).json({ ok: false, error: "Invalid id" });

    const parsed = updateSubmissionStatusSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ ok: false, error: "Invalid status" });
    }

    const found = await query<{ id: number; type: "contact" | "hire" | "career" }>(
      "select id, type from submissions where id = $1 limit 1",
      [id]
    );
    const submission = found[0];
    if (!submission?.id) return res.status(404).json({ ok: false, error: "Not found" });

    if (submission.type === "career") {
      const updatedCareer = await query<{ id: number }>(
        "update career_applications set status = $2 where submission_id = $1 returning id",
        [id, parsed.data.status]
      );
      if (!updatedCareer[0]?.id) {
        return res.status(404).json({ ok: false, error: "Career application not found" });
      }
      return res.json({ ok: true });
    }

    const updated = await query<{ id: number }>(
      [
        "update submissions",
        "set data = jsonb_set(coalesce(data, '{}'::jsonb), '{adminStatus}', to_jsonb($2::text), true)",
        "where id = $1 and type in ('contact','hire')",
        "returning id"
      ].join("\n"),
      [id, parsed.data.status]
    );

    if (!updated[0]?.id) return res.status(404).json({ ok: false, error: "Not found" });

    return res.json({ ok: true });
  } catch (err) {
    return next(err);
  }
});

adminRouter.delete("/admin/submissions/:id", requireAuth, requireAdmin, async (req: AuthedRequest, res, next) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isFinite(id)) return res.status(400).json({ ok: false, error: "Invalid id" });

    const deleted = await query<{ id: number }>("delete from submissions where id = $1 returning id", [id]);
    if (!deleted[0]?.id) return res.status(404).json({ ok: false, error: "Not found" });

    return res.json({ ok: true });
  } catch (err) {
    return next(err);
  }
});

adminRouter.get("/admin/leads/contact", requireAuth, requireAdmin, async (_req: AuthedRequest, res, next) => {
  try {
    const rows = await query(
      "select id, created_at, name, email, phone, subject from contact_submissions order by created_at desc limit 200"
    );
    return res.json({ ok: true, items: rows });
  } catch (err) {
    return next(err);
  }
});

// Alias (spec): GET /api/admin/contact
adminRouter.get("/admin/contact", requireAuth, requireAdmin, async (_req: AuthedRequest, res, next) => {
  try {
    const rows = await query(
      "select id, created_at, name, email, phone, subject from contact_submissions order by created_at desc limit 200"
    );
    return res.json({ ok: true, items: rows });
  } catch (err) {
    return next(err);
  }
});

adminRouter.get("/admin/leads/hire", requireAuth, requireAdmin, async (_req: AuthedRequest, res, next) => {
  try {
    const rows = await query(
      "select id, created_at, name, email, phone, company, project_name, budget, timeline from hire_us_submissions order by created_at desc limit 200"
    );
    return res.json({ ok: true, items: rows });
  } catch (err) {
    return next(err);
  }
});

// Alias (spec): GET /api/admin/hire
adminRouter.get("/admin/hire", requireAuth, requireAdmin, async (_req: AuthedRequest, res, next) => {
  try {
    const rows = await query(
      "select id, created_at, name, email, phone, company, project_name, budget, timeline from hire_us_submissions order by created_at desc limit 200"
    );
    return res.json({ ok: true, items: rows });
  } catch (err) {
    return next(err);
  }
});

adminRouter.get("/admin/content", requireAuth, requireAdmin, async (_req: AuthedRequest, res, next) => {
  try {
    const rows = await query("select key, value, updated_at from site_content order by key asc");
    return res.json({ ok: true, items: rows });
  } catch (err) {
    return next(err);
  }
});

const createAssetUploadUrlSchema = z
  .object({
    fileName: z.string().min(1).max(200),
    fileType: z.string().min(1).max(120),
    fileSize: z.number().int().positive()
  })
  .strict();

const allowedImageMimeTypes = new Set([
  "image/png",
  "image/jpeg",
  "image/webp",
  "image/gif",
  "image/svg+xml"
]);

function imageExtensionForMime(mime: string) {
  switch (mime) {
    case "image/png":
      return "png";
    case "image/jpeg":
      return "jpg";
    case "image/webp":
      return "webp";
    case "image/gif":
      return "gif";
    case "image/svg+xml":
      return "svg";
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

function publicObjectUrl(baseUrl: string, bucket: string, path: string) {
  const normalized = baseUrl.replace(/\/$/, "");
  const encodedPath = path
    .split("/")
    .map((p) => encodeURIComponent(p))
    .join("/");
  return `${normalized}/storage/v1/object/public/${encodeURIComponent(bucket)}/${encodedPath}`;
}

// POST /api/admin/assets/upload-url
// Creates a signed upload URL into a *public* storage bucket for CMS images.
adminRouter.post("/admin/assets/upload-url", requireAuth, requireAdmin, async (req: AuthedRequest, res, next) => {
  try {
    const parsed = createAssetUploadUrlSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ ok: false, error: "Invalid request", details: parsed.error.flatten() });
    }

    const userId = req.user?.sub;
    if (!Number.isFinite(userId)) throw new HttpError(401, "Unauthorized", true);

    const { fileName, fileType, fileSize } = parsed.data;

    if (!allowedImageMimeTypes.has(fileType)) {
      throw new HttpError(400, "Unsupported image type. Upload PNG, JPG, WEBP, GIF, or SVG.", true);
    }

    if (fileSize > env.CAREER_UPLOAD_MAX_BYTES) {
      throw new HttpError(400, `File too large. Max size is ${Math.floor(env.CAREER_UPLOAD_MAX_BYTES / (1024 * 1024))}MB.`, true);
    }

    const ext = imageExtensionForMime(fileType);
    if (!ext) throw new HttpError(400, "Unsupported image type.", true);

    const now = new Date();
    const yyyy = String(now.getUTCFullYear());
    const mm = String(now.getUTCMonth() + 1).padStart(2, "0");
    const dd = String(now.getUTCDate()).padStart(2, "0");

    const rand = crypto.randomBytes(12).toString("hex");
    const base = safeBaseName(fileName);

    const bucket = env.SUPABASE_PUBLIC_BUCKET || "site-assets";
    const path = `cms/${userId}/${yyyy}-${mm}-${dd}/img-${base}-${rand}.${ext}`;

    const supabase = getSupabaseAdmin();
    const { data, error } = await supabase.storage.from(bucket).createSignedUploadUrl(path);
    if (error || !data?.signedUrl || !data?.path) {
      throw new HttpError(502, "Failed to create upload URL. Check Supabase Storage configuration.", true);
    }

    if (!env.SUPABASE_URL) {
      throw new HttpError(503, "Supabase Storage is not configured. Set SUPABASE_URL on the backend.", true);
    }

    return res.json({
      ok: true,
      bucket,
      path: data.path,
      token: data.token,
      signedUrl: data.signedUrl,
      publicUrl: publicObjectUrl(env.SUPABASE_URL, bucket, data.path)
    });
  } catch (err) {
    return next(err);
  }
});

adminRouter.get("/admin/pricing", requireAuth, requireAdmin, async (_req: AuthedRequest, res, next) => {
  try {
    const rows = await query(
      [
        "select id, created_at, updated_at, service_key, service_name, plan_key, plan_name, price_inr, is_active, sort_order",
        "from services_pricing",
        "order by sort_order asc, service_key asc, plan_key asc"
      ].join("\n")
    );
    return res.json({ ok: true, items: rows });
  } catch (err) {
    return next(err);
  }
});

const upsertPricingSchema = z
  .object({
    serviceKey: z.string().min(1).max(120),
    serviceName: z.string().min(1).max(200),
    planKey: z.string().min(1).max(120),
    planName: z.string().min(1).max(200),
    priceInr: z.number().int().positive(),
    sortOrder: z.number().int().optional(),
    isActive: z.boolean().optional()
  })
  .strict();

adminRouter.post("/admin/pricing", requireAuth, requireAdmin, async (req: AuthedRequest, res, next) => {
  try {
    const parsed = upsertPricingSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ ok: false, error: "Invalid request", details: parsed.error.flatten() });
    }

    const input = parsed.data;
    const rows = await query<{ id: number }>(
      [
        "insert into services_pricing (service_key, service_name, plan_key, plan_name, price_inr, is_active, sort_order)",
        "values ($1,$2,$3,$4,$5,$6,$7)",
        "on conflict (service_key, plan_key) do update set",
        "service_name = excluded.service_name,",
        "plan_name = excluded.plan_name,",
        "price_inr = excluded.price_inr,",
        "is_active = excluded.is_active,",
        "sort_order = excluded.sort_order,",
        "updated_at = now()",
        "returning id"
      ].join("\n"),
      [
        input.serviceKey,
        input.serviceName,
        input.planKey,
        input.planName,
        input.priceInr,
        input.isActive ?? true,
        input.sortOrder ?? 0
      ]
    );

    return res.json({ ok: true, id: rows[0]?.id });
  } catch (err) {
    return next(err);
  }
});

const upsertContentSchema = z.object({
  key: z.string().min(1).max(120),
  value: z.unknown()
});

adminRouter.put("/admin/content", requireAuth, requireAdmin, async (req: AuthedRequest, res, next) => {
  try {
    const parsed = upsertContentSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ ok: false, error: "Invalid request", details: parsed.error.flatten() });
    }

    await query(
      "insert into site_content (key, value) values ($1,$2) on conflict (key) do update set value = excluded.value, updated_at = now()",
      [parsed.data.key, parsed.data.value]
    );

    return res.json({ ok: true });
  } catch (err) {
    return next(err);
  }
});

const careerStatusSchema = z.enum(["new", "reviewing", "shortlisted", "rejected", "hired"]);

adminRouter.get("/admin/otp", requireAuth, requireAdmin, async (req: AuthedRequest, res, next) => {
  try {
    const limitRaw = typeof req.query.limit === "string" ? Number(req.query.limit) : 200;
    const limit = Number.isFinite(limitRaw) ? Math.max(1, Math.min(500, Math.floor(limitRaw))) : 200;

    const rows = await query(
      [
        "select o.id, o.created_at, o.user_id, o.channel, o.destination, o.expires_at, o.consumed_at,",
        "u.email as user_email, u.phone as user_phone",
        "from otp_codes o",
        "join users u on u.id = o.user_id",
        "order by o.created_at desc",
        "limit $1"
      ].join("\n"),
      [limit]
    );

    return res.json({ ok: true, items: rows });
  } catch (err) {
    return next(err);
  }
});

// ── Admin Career Forms (Part 1: Custom Form Builder) ─────────────────────────
adminRouter.get("/admin/career-forms", requireAuth, requireAdmin, async (_req: AuthedRequest, res, next) => {
  try {
    const rows = await query(
      [
        "select cf.*,",
        "       count(ca.id)::int as total_applications,",
        "       count(ca.id) filter (where ca.status = 'shortlisted')::int as shortlisted_count",
        "from career_forms cf",
        "left join career_applications ca on ca.form_id = cf.id",
        "group by cf.id",
        "order by cf.created_at desc"
      ].join("\n")
    );
    return res.json({ ok: true, items: rows });
  } catch (err) {
    return next(err);
  }
});

adminRouter.post("/admin/career-forms", requireAuth, requireAdmin, async (req: AuthedRequest, res, next) => {
  try {
    const parsed = upsertCareerFormSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ ok: false, error: "Invalid career form", details: parsed.error.flatten() });
    }

    const input = parsed.data;
    const title = sanitizePlainText(input.title);
    const baseSlug = slugifyTitle(title);
    const rand = crypto.randomBytes(3).toString("hex");
    const slug = `${baseSlug}-${rand}`;

    const cleanFields = sanitizeFieldDefinitions(input.fields ?? []);
    const cleanRoles = sanitizeRoleDefinitions(input.roles ?? []);
    const deadline = input.deadline ? new Date(input.deadline).toISOString() : null;

    const inserted = await query<{
      id: number;
      title: string;
      slug: string;
      is_live: boolean;
    }>(
      [
        "insert into career_forms (title, slug, department, employment_type, location, description, is_live, deadline, roles, fields)",
        "values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)",
        "returning id, title, slug, is_live"
      ].join("\n"),
      [
        title,
        slug,
        input.department ? sanitizePlainText(input.department) : null,
        input.employmentType ? sanitizePlainText(input.employmentType) : null,
        input.location ? sanitizePlainText(input.location) : null,
        input.description ? sanitizePlainText(input.description) : null,
        input.isLive,
        deadline,
        JSON.stringify(cleanRoles),
        JSON.stringify(cleanFields)
      ]
    );

    const form = inserted[0];
    if (form?.id && form.is_live) {
      const deptLabel = input.department ? ` (${sanitizePlainText(input.department)})` : "";
      await query(
        [
          "insert into notifications (type, title, message, form_id, is_published, metadata)",
          "values ('career_form', $1, $2, $3, true, $4)"
        ].join("\n"),
        [
          `New Opening: ${form.title}`,
          `Applications are now open for ${form.title}${deptLabel}. Click to fill out the application form.`,
          form.id,
          JSON.stringify({ formTitle: form.title })
        ]
      ).catch(() => undefined);
    }

    return res.json({ ok: true, id: form?.id, form });
  } catch (err) {
    return next(err);
  }
});

adminRouter.put("/admin/career-forms/:id", requireAuth, requireAdmin, async (req: AuthedRequest, res, next) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isFinite(id) || id <= 0) return res.status(400).json({ ok: false, error: "Invalid id" });

    const parsed = upsertCareerFormSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ ok: false, error: "Invalid career form", details: parsed.error.flatten() });
    }

    const existingRows = await query<{ id: number; is_live: boolean; title: string }>(
      "select id, is_live, title from career_forms where id = $1 limit 1",
      [id]
    );
    const existing = existingRows[0];
    if (!existing) return res.status(404).json({ ok: false, error: "Career form not found" });

    const input = parsed.data;
    const title = sanitizePlainText(input.title);
    const cleanFields = sanitizeFieldDefinitions(input.fields ?? []);
    const cleanRoles = sanitizeRoleDefinitions(input.roles ?? []);
    const deadline = input.deadline ? new Date(input.deadline).toISOString() : null;

    const updated = await query(
      [
        "update career_forms set",
        "  title = $2,",
        "  department = $3,",
        "  employment_type = $4,",
        "  location = $5,",
        "  description = $6,",
        "  is_live = $7,",
        "  deadline = $8,",
        "  roles = $9,",
        "  fields = $10,",
        "  updated_at = now()",
        "where id = $1",
        "returning *"
      ].join("\n"),
      [
        id,
        title,
        input.department ? sanitizePlainText(input.department) : null,
        input.employmentType ? sanitizePlainText(input.employmentType) : null,
        input.location ? sanitizePlainText(input.location) : null,
        input.description ? sanitizePlainText(input.description) : null,
        input.isLive,
        deadline,
        JSON.stringify(cleanRoles),
        JSON.stringify(cleanFields)
      ]
    );

    // Keep form_title synced on existing applications if renamed, or notify if newly published
    if (title !== existing.title) {
      await query("update career_applications set form_title = $2 where form_id = $1", [id, title]).catch(() => undefined);
    }

    if (!existing.is_live && input.isLive) {
      const deptLabel = input.department ? ` (${sanitizePlainText(input.department)})` : "";
      await query(
        [
          "insert into notifications (type, title, message, form_id, is_published, metadata)",
          "values ('career_form', $1, $2, $3, true, $4)"
        ].join("\n"),
        [
          `New Opening: ${title}`,
          `Applications are now open for ${title}${deptLabel}. Click to fill out the application form.`,
          id,
          JSON.stringify({ formTitle: title })
        ]
      ).catch(() => undefined);
    }

    return res.json({ ok: true, form: updated[0] });
  } catch (err) {
    return next(err);
  }
});

adminRouter.delete("/admin/career-forms/:id", requireAuth, requireAdmin, async (req: AuthedRequest, res, next) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isFinite(id) || id <= 0) return res.status(400).json({ ok: false, error: "Invalid id" });

    const deleted = await query<{ id: number }>("delete from career_forms where id = $1 returning id", [id]);
    if (!deleted[0]?.id) return res.status(404).json({ ok: false, error: "Not found" });

    return res.json({ ok: true });
  } catch (err) {
    return next(err);
  }
});

// ── Admin Careers (Part 2: Applications & Automated Form-Wise Shortlisting) ───
adminRouter.get("/admin/careers", requireAuth, requireAdmin, async (req: AuthedRequest, res, next) => {
  try {
    const q = typeof req.query.q === "string" ? req.query.q.trim() : "";
    const statusRaw = typeof req.query.status === "string" ? req.query.status : undefined;
    const formFilterRaw = typeof req.query.formId === "string" ? req.query.formId.trim() : "";
    const roleFilterRaw = typeof req.query.role === "string" ? req.query.role.trim() : "";
    const limitRaw = typeof req.query.limit === "string" ? Number(req.query.limit) : 200;
    const limit = Number.isFinite(limitRaw) ? Math.max(1, Math.min(500, Math.floor(limitRaw))) : 200;

    const parsedStatus = statusRaw ? careerStatusSchema.safeParse(statusRaw) : { success: true as const, data: undefined };
    if (!parsedStatus.success) return res.status(400).json({ ok: false, error: "Invalid status" });

    let filterFormId: number | null = null;
    let filterLegacyPos: string | null = null;
    if (formFilterRaw && formFilterRaw !== "all") {
      if (formFilterRaw.startsWith("legacy:")) {
        filterLegacyPos = formFilterRaw.slice("legacy:".length);
      } else {
        const n = Number(formFilterRaw);
        if (!Number.isFinite(n) || n <= 0) {
          return res.status(400).json({ ok: false, error: "Invalid formId filter" });
        }
        filterFormId = n;
      }
    }
    const filterRole = roleFilterRaw && roleFilterRaw !== "all" ? roleFilterRaw : null;

    try {
      const [rows, formFiltersRows, legacyPositionsRows, roleCountsRows] = await Promise.all([
        query(
          [
            "select ca.id, ca.created_at, ca.user_id, ca.submission_id, ca.form_id,",
            "       coalesce(cf.title, ca.form_title, ca.position) as form_title,",
            "       ca.full_name, ca.email, ca.phone, ca.position, ca.message,",
            "       ca.resume_path, ca.cv_path, ca.resume_text, ca.cv_text,",
            "       ca.status, ca.metadata, ca.answers",
            "from career_applications ca",
            "left join career_forms cf on cf.id = ca.form_id",
            "where ($1::text is null or ca.status = $1)",
            "and ($2::bigint is null or ca.form_id = $2)",
            "and ($3::text is null or (ca.form_id is null and ca.position = $3))",
            "and ($4::text is null or lower(ca.position) = lower($4))",
            "and ($5::text = '' or ca.full_name ilike ('%' || $5 || '%') or ca.email ilike ('%' || $5 || '%') or ca.phone ilike ('%' || $5 || '%') or ca.position ilike ('%' || $5 || '%') or coalesce(cf.title, ca.form_title, '') ilike ('%' || $5 || '%') or ca.answers::text ilike ('%' || $5 || '%'))",
            "order by ca.created_at desc",
            "limit $6"
          ].join("\n"),
          [parsedStatus.data ?? null, filterFormId, filterLegacyPos, filterRole, q, limit]
        ),
        query<{
          id: number;
          title: string;
          is_live: boolean;
          roles: Array<{ id: string; title: string; department?: string; vacancies?: number; isActive?: boolean }>;
          total_count: number;
          shortlisted_count: number;
        }>(
          [
            "select cf.id, cf.title, cf.is_live, cf.roles,",
            "       count(ca.id)::int as total_count,",
            "       count(ca.id) filter (where ca.status = 'shortlisted')::int as shortlisted_count",
            "from career_forms cf",
            "left join career_applications ca on ca.form_id = cf.id",
            "group by cf.id",
            "order by cf.created_at desc"
          ].join("\n")
        ),
        query<{ position: string; total_count: number; shortlisted_count: number }>(
          [
            "select position,",
            "       count(*)::int as total_count,",
            "       count(*) filter (where status = 'shortlisted')::int as shortlisted_count",
            "from career_applications",
            "where form_id is null",
            "group by position",
            "order by total_count desc, position asc"
          ].join("\n")
        ),
        filterFormId
          ? query<{ position: string; total_count: number; shortlisted_count: number }>(
              [
                "select position,",
                "       count(*)::int as total_count,",
                "       count(*) filter (where status = 'shortlisted')::int as shortlisted_count",
                "from career_applications",
                "where form_id = $1",
                "group by position"
              ].join("\n"),
              [filterFormId]
            )
          : Promise.resolve([])
      ]);

      // Build automated roleFilters for the selected form (all configured roles + any submitted counts)
      const roleFilters: Array<{
        title: string;
        department?: string;
        total_count: number;
        shortlisted_count: number;
      }> = [];
      if (filterFormId) {
        const selectedForm = formFiltersRows.find((f) => f.id === filterFormId);
        const countMap = new Map<string, { total_count: number; shortlisted_count: number }>();
        for (const rc of roleCountsRows) {
          countMap.set(rc.position.toLowerCase(), {
            total_count: rc.total_count,
            shortlisted_count: rc.shortlisted_count,
          });
        }
        const seen = new Set<string>();
        const definedRoles = Array.isArray(selectedForm?.roles) ? selectedForm!.roles : [];
        for (const r of definedRoles) {
          if (!r?.title) continue;
          const key = r.title.toLowerCase();
          seen.add(key);
          const counts = countMap.get(key);
          roleFilters.push({
            title: r.title,
            department: r.department,
            total_count: counts?.total_count ?? 0,
            shortlisted_count: counts?.shortlisted_count ?? 0,
          });
        }
        for (const rc of roleCountsRows) {
          if (!seen.has(rc.position.toLowerCase())) {
            roleFilters.push({
              title: rc.position,
              total_count: rc.total_count,
              shortlisted_count: rc.shortlisted_count,
            });
          }
        }
      }

      return res.json({
        ok: true,
        items: rows,
        formFilters: {
          forms: formFiltersRows,
          legacyPositions: legacyPositionsRows,
          roleFilters
        }
      });
    } catch (err: any) {
      if (err?.code !== "42P01") throw err;

      const rows = await query(
        [
          "select id, created_at, null::bigint as user_id, null::bigint as submission_id, null::bigint as form_id, position as form_title, name as full_name, email, phone, position, null::text as message, resume_url as resume_path, null::text as cv_path, null::text as resume_text, null::text as cv_text, 'new'::text as status, '{}'::jsonb as metadata, '{}'::jsonb as answers",
          "from careers",
          "where ($1::text = '' or name ilike ('%' || $1 || '%') or email ilike ('%' || $1 || '%') or coalesce(phone,'') ilike ('%' || $1 || '%') or coalesce(position,'') ilike ('%' || $1 || '%'))",
          "order by created_at desc",
          "limit $2"
        ].join("\n"),
        [q, limit]
      );

      return res.json({ ok: true, items: rows, formFilters: { forms: [], legacyPositions: [] } });
    }
  } catch (err) {
    return next(err);
  }
});

const publishShortlistSchema = z
  .object({
    includeNames: z.boolean().default(false),
    customMessage: z.string().max(1000).optional(),
    role: z.string().max(160).optional()
  })
  .strict();

adminRouter.post("/admin/careers/forms/:formId/publish-shortlist", requireAuth, requireAdmin, async (req: AuthedRequest, res, next) => {
  try {
    const formId = Number(req.params.formId);
    if (!Number.isFinite(formId) || formId <= 0) {
      return res.status(400).json({ ok: false, error: "Invalid formId" });
    }

    const parsed = publishShortlistSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      return res.status(400).json({ ok: false, error: "Invalid request", details: parsed.error.flatten() });
    }

    const formRows = await query<{ id: number; title: string }>(
      "select id, title from career_forms where id = $1 limit 1",
      [formId]
    );
    const form = formRows[0];
    if (!form) return res.status(404).json({ ok: false, error: "Career form not found" });

    const roleFilter = parsed.data.role?.trim() && parsed.data.role !== "all" ? parsed.data.role.trim() : null;

    // Only select full_name (NEVER email, phone, resume_path, or cv_path!)
    const shortlistedRows = await query<{ full_name: string }>(
      [
        "select full_name from career_applications",
        "where form_id = $1 and status = 'shortlisted'",
        "  and ($2::text is null or lower(position) = lower($2))",
        "order by created_at asc"
      ].join("\n"),
      [formId, roleFilter]
    );

    const count = shortlistedRows.length;
    if (count === 0) {
      return res.status(400).json({ ok: false, error: "No shortlisted candidates found for this selection yet." });
    }

    const targetLabel = roleFilter ? `${form.title} (${roleFilter})` : form.title;

    const names = parsed.data.includeNames
      ? shortlistedRows.map((r) => sanitizePlainText(r.full_name)).filter(Boolean)
      : undefined;

    const message = parsed.data.customMessage?.trim()
      ? sanitizePlainText(parsed.data.customMessage)
      : `${count} candidate${count > 1 ? "s have" : " has"} been shortlisted for ${targetLabel}. Sign in and check My Submissions for your personal application status.`;

    const inserted = await query<{ id: number }>(
      [
        "insert into notifications (type, title, message, form_id, is_published, metadata)",
        "values ('shortlist', $1, $2, $3, true, $4)",
        "returning id"
      ].join("\n"),
      [
        `Shortlist Released: ${targetLabel}`,
        message,
        form.id,
        JSON.stringify({
          formTitle: targetLabel,
          shortlistedCount: count,
          ...(names ? { shortlistedNames: names } : {})
        })
      ]
    );

    return res.json({ ok: true, id: inserted[0]?.id, shortlistedCount: count });
  } catch (err) {
    return next(err);
  }
});

// ── Admin Notifications / Announcements ───────────────────────────────────────
adminRouter.get("/admin/notifications", requireAuth, requireAdmin, async (_req: AuthedRequest, res, next) => {
  try {
    const rows = await query(
      [
        "select n.*, cf.title as form_title",
        "from notifications n",
        "left join career_forms cf on cf.id = n.form_id",
        "order by n.created_at desc",
        "limit 100"
      ].join("\n")
    );
    return res.json({ ok: true, items: rows });
  } catch (err) {
    return next(err);
  }
});

const createNotificationSchema = z
  .object({
    type: z.enum(["announcement", "career_form", "shortlist"]).default("announcement"),
    title: z.string().min(2).max(160),
    message: z.string().min(2).max(1500),
    formId: z.coerce.number().int().positive().optional().nullable()
  })
  .strict();

adminRouter.post("/admin/notifications", requireAuth, requireAdmin, async (req: AuthedRequest, res, next) => {
  try {
    const parsed = createNotificationSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ ok: false, error: "Invalid notification", details: parsed.error.flatten() });
    }

    const title = sanitizePlainText(parsed.data.title);
    const message = sanitizePlainText(parsed.data.message);
    const inserted = await query<{ id: number }>(
      [
        "insert into notifications (type, title, message, form_id, is_published, metadata)",
        "values ($1,$2,$3,$4,true,'{}'::jsonb)",
        "returning id"
      ].join("\n"),
      [parsed.data.type, title, message, parsed.data.formId ?? null]
    );

    return res.json({ ok: true, id: inserted[0]?.id });
  } catch (err) {
    return next(err);
  }
});

adminRouter.delete("/admin/notifications/:id", requireAuth, requireAdmin, async (req: AuthedRequest, res, next) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isFinite(id) || id <= 0) return res.status(400).json({ ok: false, error: "Invalid id" });
    const deleted = await query<{ id: number }>("delete from notifications where id = $1 returning id", [id]);
    if (!deleted[0]?.id) return res.status(404).json({ ok: false, error: "Not found" });
    return res.json({ ok: true });
  } catch (err) {
    return next(err);
  }
});

const updateCareerStatusSchema = z.object({ status: careerStatusSchema }).strict();

adminRouter.patch("/admin/careers/:id", requireAuth, requireAdmin, async (req: AuthedRequest, res, next) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isFinite(id)) return res.status(400).json({ ok: false, error: "Invalid id" });

    const parsed = updateCareerStatusSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ ok: false, error: "Invalid request", details: parsed.error.flatten() });
    }

    const rows = await query<{ id: number }>(
      "update career_applications set status = $2 where id = $1 returning id",
      [id, parsed.data.status]
    );

    if (!rows[0]?.id) return res.status(404).json({ ok: false, error: "Not found" });
    return res.json({ ok: true });
  } catch (err) {
    return next(err);
  }
});

adminRouter.delete("/admin/careers/legacy/clear", requireAuth, requireAdmin, async (_req: AuthedRequest, res, next) => {
  try {
    const rows = await query<{ id: number; submission_id: number | null; resume_path: string | null; cv_path: string | null }>(
      "delete from career_applications where form_id is null returning id, submission_id, resume_path, cv_path"
    );
    const submissionIds = rows.map((r) => r.submission_id).filter((id): id is number => Number.isFinite(id));
    if (submissionIds.length > 0) {
      await query("delete from submissions where id = any($1::bigint[])", [submissionIds]).catch(() => undefined);
    }
    await query("delete from submissions where type = 'career' and (data->>'formId') is null").catch(() => undefined);

    const filePaths = rows
      .flatMap((r) => [r.resume_path, r.cv_path])
      .filter((p): p is string => Boolean(p && p.startsWith("career/")));
    if (filePaths.length > 0) {
      try {
        const supabase = getSupabaseAdmin();
        await supabase.storage.from(getResumesBucketId()).remove(filePaths);
      } catch {
        // Non-fatal
      }
    }

    return res.json({ ok: true, deletedCount: rows.length });
  } catch (err) {
    return next(err);
  }
});

adminRouter.delete("/admin/careers/:id", requireAuth, requireAdmin, async (req: AuthedRequest, res, next) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isFinite(id) || id <= 0) return res.status(400).json({ ok: false, error: "Invalid id" });

    const rows = await query<{ id: number; submission_id: number | null; resume_path: string | null; cv_path: string | null; answers: Record<string, any> }>(
      "delete from career_applications where id = $1 returning id, submission_id, resume_path, cv_path, answers",
      [id]
    );
    const deleted = rows[0];
    if (!deleted?.id) return res.status(404).json({ ok: false, error: "Not found" });

    if (deleted.submission_id) {
      await query("delete from submissions where id = $1", [deleted.submission_id]).catch(() => undefined);
    }

    const answerPaths = deleted.answers
      ? Object.values(deleted.answers)
          .map((v: any) => (typeof v?.filePath === "string" ? v.filePath : null))
          .filter((p): p is string => Boolean(p && p.startsWith("career/")))
      : [];
    const filePaths = [deleted.resume_path, deleted.cv_path, ...answerPaths].filter(
      (p): p is string => Boolean(p && p.startsWith("career/"))
    );
    if (filePaths.length > 0) {
      try {
        const supabase = getSupabaseAdmin();
        await supabase.storage.from(getResumesBucketId()).remove(filePaths);
      } catch {
        // Non-fatal
      }
    }

    return res.json({ ok: true });
  } catch (err) {
    return next(err);
  }
});

const downloadUrlQuerySchema = z
  .object({
    kind: z.enum(["resume", "cv"]),
    expiresInSeconds: z
      .preprocess(
        (v) => (typeof v === "string" && v.trim() !== "" ? Number(v) : v),
        z.number().int().positive().max(3600).optional()
      )
  })
  .strict();

adminRouter.get("/admin/careers/:id/download-url", requireAuth, requireAdmin, async (req: AuthedRequest, res, next) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isFinite(id)) return res.status(400).json({ ok: false, error: "Invalid id" });

    const parsed = downloadUrlQuerySchema.safeParse(req.query);
    if (!parsed.success) {
      return res.status(400).json({ ok: false, error: "Invalid request", details: parsed.error.flatten() });
    }

    const expiresInSeconds = parsed.data.expiresInSeconds ?? 600;

    const rows = await query<{ resume_path: string | null; cv_path: string | null }>(
      "select resume_path, cv_path from career_applications where id = $1 limit 1",
      [id]
    );

    const record = rows[0];
    if (!record) return res.status(404).json({ ok: false, error: "Not found" });

    const path = parsed.data.kind === "resume" ? record.resume_path : record.cv_path;
    if (!path) return res.status(404).json({ ok: false, error: "File not available" });

    const supabase = getSupabaseAdmin();
    const bucket = getResumesBucketId();

    const { data, error } = await supabase.storage.from(bucket).createSignedUrl(path, expiresInSeconds);
    if (error || !data?.signedUrl) {
      throw new HttpError(502, "Failed to create signed URL. Check Supabase Storage configuration.", true);
    }

    return res.json({ ok: true, url: data.signedUrl, expiresInSeconds });
  } catch (err) {
    return next(err);
  }
});

const resumesDownloadUrlSchema = z
  .object({
    kind: z.enum(["resume", "cv"]).optional(),
    path: z.string().min(1).max(800),
    expiresInSeconds: z.number().int().positive().max(3600).optional()
  })
  .strict();

// POST /api/admin/resumes/download-url
// Creates a signed download URL for an object in the resumes bucket.
// Intended for legacy submission records that only store storage paths.
adminRouter.post("/admin/resumes/download-url", requireAuth, requireAdmin, async (req: AuthedRequest, res, next) => {
  try {
    const parsed = resumesDownloadUrlSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ ok: false, error: "Invalid request", details: parsed.error.flatten() });
    }

    const expiresInSeconds = parsed.data.expiresInSeconds ?? 600;
    const path = parsed.data.path;

    // Basic guard against signing arbitrary objects.
    // Career uploads use the `career/` prefix.
    if (!path.startsWith("career/") || path.includes("..")) {
      return res.status(400).json({ ok: false, error: "Invalid path" });
    }

    const supabase = getSupabaseAdmin();
    const bucket = getResumesBucketId();

    const { data, error } = await supabase.storage.from(bucket).createSignedUrl(path, expiresInSeconds);
    if (error || !data?.signedUrl) {
      throw new HttpError(502, "Failed to create signed URL. Check Supabase Storage configuration.", true);
    }

    return res.json({ ok: true, url: data.signedUrl, expiresInSeconds });
  } catch (err) {
    return next(err);
  }
});

// ── User Management ──────────────────────────────────────────────────────────

// GET /admin/users
adminRouter.get("/admin/users", requireAuth, requireAdmin, async (req: AuthedRequest, res, next) => {
  try {
    const supabase = getSupabaseAdmin();
    // Fetch profiles with pagination
    const page = Number(req.query.page) || 1;
    const limit = Number(req.query.limit) || 20;
    const offset = (page - 1) * limit;

    const { data: profiles, error, count } = await supabase
      .from("profiles")
      .select("*", { count: "exact" })
      .range(offset, offset + limit - 1)
      .order("created_at", { ascending: false });

    if (error) throw error;

    return res.json({ ok: true, items: profiles, total: count });
  } catch (err) {
    return next(err);
  }
});

// PATCH /admin/users/:id/role
const updateUserRoleSchema = z.object({ role: z.enum(["admin", "user"]) }).strict();

adminRouter.patch("/admin/users/:id/role", requireAuth, requireAdmin, async (req: AuthedRequest, res, next) => {
  try {
    const id = String(req.params.id ?? "").trim();
    if (!/^[0-9a-f-]{36}$/i.test(id)) {
      return res.status(400).json({ ok: false, error: "Invalid user id" });
    }

    const parsed = updateUserRoleSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ ok: false, error: "Invalid role" });
    }

    if (req.user?.id === id && parsed.data.role !== "admin") {
      return res.status(400).json({ ok: false, error: "You cannot demote your own admin account." });
    }

    const supabase = getSupabaseAdmin();
    const { error } = await supabase
      .from("profiles")
      .update({ role: parsed.data.role })
      .eq("id", id);

    if (error) throw error;

    return res.json({ ok: true });
  } catch (err) {
    return next(err);
  }
});

// GET /admin/stats (Alias to analytics)
adminRouter.get("/admin/stats", requireAuth, requireAdmin, async (req, res, next) => {
    // Reuse the logic from /admin/analytics or redirect internally
    // reusing the handler logic for simplicity:
    try {
        const supabase = getSupabaseAdmin();
        const { count: totalUsers } = await supabase.from("profiles").select("*", { count: "exact", head: true });
        
        // Count other stats if needed for the dashboard cards
        const contactSubmissions = (await query<{n:string}>("select count(*) as n from submissions where type = 'contact'"))[0]?.n || 0;
        const hireSubmissions = (await query<{n:string}>("select count(*) as n from submissions where type = 'hire'"))[0]?.n || 0;
        const careerApplications = (await query<{n:string}>("select count(*) as n from career_applications"))[0]?.n || 0;

        return res.json({
            ok: true,
            stats: {
                totalUsers,
                contactSubmissions: Number(contactSubmissions),
                hireSubmissions: Number(hireSubmissions),
                careerApplications: Number(careerApplications)
            }
        });
    } catch (err) {
        next(err);
    }
});
