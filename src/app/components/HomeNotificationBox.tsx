import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router";
import { motion } from "motion/react";
import { Bell, Briefcase, Award, Megaphone, ArrowRight, Sparkles } from "lucide-react";

import { useAuth } from "../auth/AuthProvider";
import { useAuthGuard } from "../auth/useAuthGuard";
import { fetchPublicNotifications, type PublicNotificationsResponse } from "../services/platformService";

function isToday(iso: string) {
  const d = new Date(iso);
  const now = new Date();
  return (
    d.getFullYear() === now.getFullYear() &&
    d.getMonth() === now.getMonth() &&
    d.getDate() === now.getDate()
  );
}

export function HomeNotificationBox() {
  const navigate = useNavigate();
  const { isAuthed } = useAuth();
  const { guardNavigate } = useAuthGuard();

  const [data, setData] = useState<PublicNotificationsResponse | null>(null);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    let mounted = true;
    fetchPublicNotifications(6)
      .then((res) => {
        if (mounted) setData(res);
      })
      .catch(() => {
        // Non-blocking on Home page
      })
      .finally(() => {
        if (mounted) setLoaded(true);
      });
    return () => {
      mounted = false;
    };
  }, [isAuthed]);

  const items = data?.items ?? [];
  const summary = data?.summary ?? { liveFormsCount: 0, todayFormsCount: 0, shortlistCount: 0 };

  return (
    <section className="py-10 bg-slate-50 border-b border-slate-200/80">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <motion.div
          initial={{ opacity: 0, y: 18 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true }}
          className="rounded-3xl border border-slate-200 bg-white shadow-lg overflow-hidden"
        >
          {/* Top Notification Bar Header */}
          <div className="bg-gradient-to-r from-slate-900 via-blue-950 to-blue-900 px-6 py-5 text-white flex flex-col md:flex-row md:items-center md:justify-between gap-4">
            <div className="flex items-start sm:items-center gap-3.5">
              <div className="relative h-11 w-11 rounded-2xl bg-white/10 border border-white/15 flex items-center justify-center shrink-0">
                <Bell size={20} className="text-blue-200" />
                {items.length > 0 ? (
                  <span className="absolute -top-1 -right-1 flex h-3.5 w-3.5">
                    <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75" />
                    <span className="relative inline-flex rounded-full h-3.5 w-3.5 bg-emerald-500 border-2 border-slate-900" />
                  </span>
                ) : null}
              </div>
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="text-lg sm:text-xl font-bold font-poppins tracking-tight">
                    Hiring &amp; Company Notifications
                  </h2>
                  {summary.todayFormsCount > 0 ? (
                    <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/20 border border-emerald-400/30 px-2.5 py-0.5 text-[11px] font-bold text-emerald-200">
                      <Sparkles size={11} /> {summary.todayFormsCount} New Today
                    </span>
                  ) : null}
                </div>
                <p className="text-xs sm:text-sm text-blue-100/80 mt-0.5">
                  {summary.liveFormsCount > 0
                    ? `${summary.liveFormsCount} active career form${summary.liveFormsCount > 1 ? "s" : ""} open now — click any form to apply directly.`
                    : "Latest job openings, shortlist releases, and official updates."}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2.5 shrink-0">
              <Link
                to="/careers"
                className="inline-flex items-center gap-1.5 rounded-xl bg-white/10 border border-white/20 px-4 py-2.5 text-xs font-semibold text-white hover:bg-white/20 transition-colors"
              >
                <Briefcase size={14} /> Open Roles ({summary.liveFormsCount})
              </Link>
              <Link
                to="/notifications"
                className="inline-flex items-center gap-1.5 rounded-xl bg-white px-4 py-2.5 text-xs font-bold text-blue-950 hover:bg-blue-50 shadow-sm transition-colors"
              >
                All Notifications <ArrowRight size={14} />
              </Link>
            </div>
          </div>

          {/* Notification Cards Body */}
          <div className="p-5 sm:p-6">
            {!loaded ? (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {[1, 2].map((n) => (
                  <div key={n} className="h-24 rounded-2xl bg-slate-100 animate-pulse" />
                ))}
              </div>
            ) : items.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-slate-200 bg-slate-50/70 p-6 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
                <div>
                  <div className="text-sm font-semibold text-slate-900">No new notifications posted right now</div>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Visit the Careers or Notifications page anytime to check for new job forms and shortlist updates.
                  </p>
                </div>
                <Link
                  to="/notifications"
                  className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50 shrink-0"
                >
                  Open Notifications Page <ArrowRight size={13} />
                </Link>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                {items.slice(0, 4).map((item) => {
                  const isCareerForm = item.type === "career_form" && Boolean(item.form_id);
                  const isShortlist = item.type === "shortlist";
                  const recentToday = isToday(item.created_at);

                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => {
                        if (isCareerForm && item.form_id) {
                          guardNavigate(`/careers/apply/${item.form_id}`);
                        } else {
                          navigate("/notifications");
                        }
                      }}
                      className="group text-left rounded-2xl border border-slate-200 bg-slate-50/50 hover:bg-white hover:border-blue-300 hover:shadow-md p-4 transition-all flex items-start gap-3.5"
                    >
                      <div
                        className={`h-10 w-10 rounded-xl flex items-center justify-center shrink-0 ${
                          isCareerForm
                            ? "bg-blue-100 text-blue-700"
                            : isShortlist
                              ? "bg-emerald-100 text-emerald-700"
                              : "bg-amber-100 text-amber-700"
                        }`}
                      >
                        {isCareerForm ? (
                          <Briefcase size={18} />
                        ) : isShortlist ? (
                          <Award size={18} />
                        ) : (
                          <Megaphone size={18} />
                        )}
                      </div>

                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span
                            className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${
                              isCareerForm
                                ? "bg-blue-50 text-blue-700 border border-blue-200"
                                : isShortlist
                                  ? "bg-emerald-50 text-emerald-700 border border-emerald-200"
                                  : "bg-amber-50 text-amber-800 border border-amber-200"
                            }`}
                          >
                            {isCareerForm ? "Career Form" : isShortlist ? "Shortlist" : "Notice"}
                          </span>
                          {recentToday ? (
                            <span className="rounded-full bg-rose-50 text-rose-600 px-2 py-0.5 text-[10px] font-bold">
                              TODAY
                            </span>
                          ) : null}
                          <span className="text-[11px] text-slate-400">
                            {new Date(item.created_at).toLocaleDateString("en-IN", { dateStyle: "medium" })}
                          </span>
                        </div>

                        <div className="mt-1.5 text-sm font-bold text-slate-900 group-hover:text-blue-700 transition-colors truncate">
                          {item.title}
                        </div>
                        <p className="mt-0.5 text-xs text-slate-600 line-clamp-2">{item.message}</p>

                        <div className="mt-2 inline-flex items-center gap-1 text-xs font-semibold text-blue-600">
                          {isCareerForm ? "Click to Fill Form" : "View Details"}
                          <ArrowRight size={12} className="group-hover:translate-x-0.5 transition-transform" />
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </motion.div>
      </div>
    </section>
  );
}
