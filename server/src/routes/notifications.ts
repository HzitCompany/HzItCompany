import { Router } from "express";
import { query } from "../lib/db.js";
import { optionalAuth, type AuthedRequest } from "../middleware/auth.js";

export const notificationsRouter = Router();

notificationsRouter.get("/", optionalAuth, async (req: AuthedRequest, res, next) => {
  try {
    const limitRaw = typeof req.query.limit === "string" ? Number(req.query.limit) : 50;
    const limit = Number.isFinite(limitRaw) ? Math.max(1, Math.min(100, Math.floor(limitRaw))) : 50;

    const [items, countsRows] = await Promise.all([
      query<{
        id: number;
        created_at: string;
        type: "career_form" | "shortlist" | "announcement";
        title: string;
        message: string;
        form_id: number | null;
        metadata: Record<string, unknown>;
        form_title: string | null;
        form_slug: string | null;
        form_department: string | null;
        form_employment_type: string | null;
        form_location: string | null;
        form_is_live: boolean | null;
        form_deadline: string | null;
      }>(
        [
          "select n.id, n.created_at, n.type, n.title, n.message, n.form_id, n.metadata,",
          "       cf.title as form_title, cf.slug as form_slug, cf.department as form_department,",
          "       cf.employment_type as form_employment_type, cf.location as form_location,",
          "       cf.is_live as form_is_live, cf.deadline as form_deadline",
          "from notifications n",
          "left join career_forms cf on cf.id = n.form_id",
          "where n.is_published = true",
          "  and (n.type <> 'career_form' or cf.is_live = true)",
          "order by n.created_at desc",
          "limit $1"
        ].join("\n"),
        [limit]
      ),
      query<{ live_forms: string; today_forms: string; shortlist_notices: string }>(
        [
          "select",
          "  (select count(*)::text from career_forms where is_live = true) as live_forms,",
          "  (select count(*)::text from career_forms where is_live = true and created_at >= date_trunc('day', now())) as today_forms,",
          "  (select count(*)::text from notifications where is_published = true and type = 'shortlist') as shortlist_notices"
        ].join("\n")
      )
    ]);

    // If user is logged in, include ONLY their own application status per form_id (never other users' info).
    let myApplicationsByFormId: Record<number, string> = {};
    if (req.user?.id) {
      const myApps = await query<{ form_id: number; status: string }>(
        [
          "select form_id, status",
          "from career_applications",
          "where supabase_uid = $1 and form_id is not null",
          "order by created_at desc"
        ].join("\n"),
        [req.user.id]
      );
      for (const row of myApps) {
        if (row.form_id && !myApplicationsByFormId[row.form_id]) {
          myApplicationsByFormId[row.form_id] = row.status;
        }
      }
    }

    // Defensive PII strip on metadata
    const safeItems = items.map((item) => {
      const meta = (item.metadata ?? {}) as Record<string, unknown>;
      const safeMeta: Record<string, unknown> = {
        formTitle: meta.formTitle ?? item.form_title ?? null,
        shortlistedCount: typeof meta.shortlistedCount === "number" ? meta.shortlistedCount : undefined,
        shortlistedNames: Array.isArray(meta.shortlistedNames)
          ? meta.shortlistedNames.filter((x) => typeof x === "string").slice(0, 100)
          : undefined,
      };
      return {
        ...item,
        metadata: safeMeta,
      };
    });

    const summary = countsRows[0] ?? { live_forms: "0", today_forms: "0", shortlist_notices: "0" };

    return res.json({
      ok: true,
      items: safeItems,
      summary: {
        liveFormsCount: Number(summary.live_forms ?? 0),
        todayFormsCount: Number(summary.today_forms ?? 0),
        shortlistCount: Number(summary.shortlist_notices ?? 0),
      },
      myApplicationsByFormId,
    });
  } catch (err) {
    return next(err);
  }
});
