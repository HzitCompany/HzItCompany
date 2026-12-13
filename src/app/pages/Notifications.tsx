import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router";
import { motion } from "motion/react";
import {
  Bell,
  Briefcase,
  Award,
  Megaphone,
  ArrowRight,
  Calendar,
  MapPin,
  CheckCircle2,
  ShieldCheck,
} from "lucide-react";

import { Seo } from "../components/Seo";
import { useAuth } from "../auth/AuthProvider";
import { useAuthGuard } from "../auth/useAuthGuard";
import { fetchPublicNotifications, type PublicNotificationsResponse } from "../services/platformService";

type FilterType = "all" | "career_form" | "shortlist" | "announcement";

function isToday(iso: string) {
  const d = new Date(iso);
  const now = new Date();
  return (
    d.getFullYear() === now.getFullYear() &&
    d.getMonth() === now.getMonth() &&
    d.getDate() === now.getDate()
  );
}

export function Notifications() {
  const { isAuthed } = useAuth();
  const { guardNavigate } = useAuthGuard();

  const [data, setData] = useState<PublicNotificationsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<FilterType>("all");

  useEffect(() => {
    let mounted = true;
    setLoading(true);
    fetchPublicNotifications(60)
      .then((res) => {
        if (!mounted) return;
        setData(res);
      })
      .catch((e: any) => {
        if (!mounted) return;
        setError(e?.message ?? "Failed to load notifications");
      })
      .finally(() => {
        if (mounted) setLoading(false);
      });
    return () => {
      mounted = false;
    };
  }, [isAuthed]);

  const items = useMemo(() => {
    const all = data?.items ?? [];
    if (filter === "all") return all;
    return all.filter((i) => i.type === filter);
  }, [data, filter]);

  const summary = data?.summary ?? { liveFormsCount: 0, todayFormsCount: 0, shortlistCount: 0 };
  const myApps = data?.myApplicationsByFormId ?? {};

  return (
    <div className="min-h-screen bg-slate-50">
      <Seo
        title="Notifications & Hiring Updates"
        description="Live career openings, shortlist announcements, and company updates from HZ IT Company."
        path="/notifications"
      />

      {/* Header */}
      <section className="pt-32 pb-14 bg-gradient-to-br from-slate-900 via-blue-950 to-blue-900 text-white">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8">
          <motion.div initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }}>
            <div className="inline-flex items-center gap-2 rounded-full bg-white/10 border border-white/15 px-3.5 py-1 text-xs font-semibold text-blue-200 mb-3">
              <Bell size={13} /> Company Notice Board
            </div>
            <h1 className="text-3xl md:text-5xl font-bold font-poppins tracking-tight">
              Notifications &amp; Career Alerts
            </h1>
            <p className="mt-3 text-sm md:text-base text-blue-100/85 max-w-2xl">
              Stay updated on new job forms, shortlist releases, and official announcements. Click any open role to sign in and apply directly.
            </p>

            {/* Quick Stats */}
            <div className="mt-7 grid grid-cols-1 sm:grid-cols-3 gap-4 max-w-2xl">
              <div className="rounded-2xl bg-white/10 border border-white/15 px-4 py-3.5">
                <div className="text-xs text-blue-200">Live Career Forms</div>
                <div className="text-2xl font-bold mt-0.5">{summary.liveFormsCount}</div>
              </div>
              <div className="rounded-2xl bg-white/10 border border-white/15 px-4 py-3.5">
                <div className="text-xs text-blue-200">Released Today</div>
                <div className="text-2xl font-bold mt-0.5">{summary.todayFormsCount}</div>
              </div>
              <div className="rounded-2xl bg-emerald-500/20 border border-emerald-400/30 px-4 py-3.5">
                <div className="text-xs text-emerald-200">Shortlist Notices</div>
                <div className="text-2xl font-bold mt-0.5 text-emerald-300">{summary.shortlistCount}</div>
              </div>
            </div>
          </motion.div>
        </div>
      </section>

      <section className="py-10">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8">
          {/* Filter Tabs */}
          <div className="flex flex-wrap items-center justify-between gap-3 mb-6">
            <div className="flex flex-wrap gap-2">
              {[
                { key: "all", label: "All Updates" },
                { key: "career_form", label: "Live Job Forms" },
                { key: "shortlist", label: "Shortlists" },
                { key: "announcement", label: "Announcements" },
              ].map((tab) => (
                <button
                  key={tab.key}
                  type="button"
                  onClick={() => setFilter(tab.key as FilterType)}
                  className={`rounded-xl px-4 py-2 text-xs font-semibold border transition-colors ${
                    filter === tab.key
                      ? "bg-blue-600 text-white border-blue-600 shadow-sm"
                      : "bg-white text-slate-700 border-slate-200 hover:bg-slate-100"
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <Link
              to="/careers"
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-blue-700 hover:underline"
            >
              Browse All Career Forms <ArrowRight size={13} />
            </Link>
          </div>

          {error ? (
            <div className="rounded-2xl border border-rose-200 bg-rose-50 px-5 py-4 text-sm text-rose-800 mb-6">
              {error}
            </div>
          ) : null}

          {loading ? (
            <div className="space-y-4">
              {[1, 2, 3].map((n) => (
                <div key={n} className="h-32 rounded-2xl border border-slate-200 bg-white animate-pulse" />
              ))}
            </div>
          ) : items.length === 0 ? (
            <div className="rounded-3xl border border-slate-200 bg-white p-12 text-center shadow-sm">
              <Bell size={36} className="mx-auto text-slate-300 mb-3" />
              <h2 className="text-lg font-bold text-slate-900 font-poppins">No Notifications Yet</h2>
              <p className="mt-1 text-sm text-slate-500">
                New job openings, shortlist releases, and company notices will appear here automatically.
              </p>
            </div>
          ) : (
            <div className="space-y-4">
              {items.map((item, idx) => {
                const myStatus = item.form_id ? myApps[item.form_id] : undefined;
                const recentToday = isToday(item.created_at);
                const shortlistedNames = Array.isArray(item.metadata?.shortlistedNames)
                  ? item.metadata.shortlistedNames
                  : null;

                return (
                  <motion.div
                    key={item.id}
                    initial={{ opacity: 0, y: 12 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ delay: Math.min(idx * 0.04, 0.2) }}
                    className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-6 shadow-sm hover:border-blue-300 transition-all"
                  >
                    <div className="flex flex-col md:flex-row md:items-start md:justify-between gap-4">
                      <div className="flex items-start gap-4 min-w-0">
                        <div
                          className={`h-11 w-11 rounded-xl flex items-center justify-center shrink-0 ${
                            item.type === "career_form"
                              ? "bg-blue-50 text-blue-600 border border-blue-200"
                              : item.type === "shortlist"
                                ? "bg-emerald-50 text-emerald-600 border border-emerald-200"
                                : "bg-amber-50 text-amber-600 border border-amber-200"
                          }`}
                        >
                          {item.type === "career_form" ? (
                            <Briefcase size={20} />
                          ) : item.type === "shortlist" ? (
                            <Award size={20} />
                          ) : (
                            <Megaphone size={20} />
                          )}
                        </div>

                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <span
                              className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold uppercase ${
                                item.type === "career_form"
                                  ? "bg-blue-50 text-blue-700"
                                  : item.type === "shortlist"
                                    ? "bg-emerald-50 text-emerald-700"
                                    : "bg-amber-50 text-amber-800"
                              }`}
                            >
                              {item.type === "career_form"
                                ? "Live Form"
                                : item.type === "shortlist"
                                  ? "Shortlist Released"
                                  : "Announcement"}
                            </span>
                            {recentToday ? (
                              <span className="rounded-full bg-rose-50 border border-rose-200 px-2 py-0.5 text-[11px] font-bold text-rose-600">
                                TODAY
                              </span>
                            ) : null}
                            {myStatus === "shortlisted" ? (
                              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-600 px-2.5 py-0.5 text-[11px] font-bold text-white">
                                <CheckCircle2 size={11} /> You are Shortlisted!
                              </span>
                            ) : myStatus ? (
                              <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-[11px] font-semibold text-slate-700 capitalize">
                                Your Status: {myStatus}
                              </span>
                            ) : null}
                          </div>

                          <h2 className="mt-2 text-lg font-bold text-slate-900 font-poppins">{item.title}</h2>
                          <p className="mt-1 text-sm text-slate-600 leading-relaxed whitespace-pre-wrap">{item.message}</p>

                          {/* Meta row for career forms */}
                          {item.type === "career_form" ? (
                            <div className="mt-3 flex flex-wrap gap-3 text-xs text-slate-500">
                              {item.form_department ? <span>{item.form_department}</span> : null}
                              {item.form_employment_type ? <span>• {item.form_employment_type}</span> : null}
                              {item.form_location ? (
                                <span className="inline-flex items-center gap-1">
                                  <MapPin size={12} /> {item.form_location}
                                </span>
                              ) : null}
                            </div>
                          ) : null}

                          {/* Optional safe shortlist display names (never PII/CVs) */}
                          {item.type === "shortlist" && shortlistedNames && shortlistedNames.length > 0 ? (
                            <div className="mt-3 rounded-xl border border-emerald-200 bg-emerald-50/50 p-3">
                              <div className="text-xs font-semibold text-emerald-900 mb-1.5">
                                Shortlisted Candidates ({shortlistedNames.length})
                              </div>
                              <div className="flex flex-wrap gap-1.5">
                                {shortlistedNames.map((name, i) => (
                                  <span
                                    key={`${name}-${i}`}
                                    className="rounded-lg bg-white border border-emerald-200 px-2.5 py-1 text-xs font-medium text-emerald-800"
                                  >
                                    {name}
                                  </span>
                                ))}
                              </div>
                            </div>
                          ) : null}

                          <div className="mt-3 inline-flex items-center gap-1.5 text-xs text-slate-400">
                            <Calendar size={12} />
                            {new Date(item.created_at).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" })}
                          </div>
                        </div>
                      </div>

                      {/* Action button */}
                      <div className="shrink-0 flex items-center gap-2">
                        {item.type === "career_form" && item.form_id ? (
                          <button
                            type="button"
                            onClick={() => guardNavigate(`/careers/apply/${item.form_id}`)}
                            className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 px-4 py-2.5 text-xs font-semibold text-white hover:bg-blue-700 shadow-sm transition-colors"
                          >
                            {isAuthed ? "Fill Form Now" : "Sign In & Fill Form"}
                            <ArrowRight size={14} />
                          </button>
                        ) : item.type === "shortlist" ? (
                          <button
                            type="button"
                            onClick={() => guardNavigate("/submissions")}
                            className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-300 bg-emerald-50 px-4 py-2.5 text-xs font-semibold text-emerald-800 hover:bg-emerald-100 transition-colors"
                          >
                            Check My Status
                            <ArrowRight size={14} />
                          </button>
                        ) : null}
                      </div>
                    </div>
                  </motion.div>
                );
              })}
            </div>
          )}

          <div className="mt-8 rounded-2xl border border-slate-200 bg-white px-5 py-4 flex items-center gap-3 text-xs text-slate-600">
            <ShieldCheck size={18} className="text-blue-600 shrink-0" />
            <span>
              Privacy protected: Applicant resumes, CVs, phone numbers, and email addresses are never shared in public notifications.
            </span>
          </div>
        </div>
      </section>
    </div>
  );
}
