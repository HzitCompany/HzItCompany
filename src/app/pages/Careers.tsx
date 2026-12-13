import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router";
import { motion } from "motion/react";
import {
  Briefcase,
  MapPin,
  Clock,
  ArrowRight,
  Search,
  Sparkles,
  CheckCircle2,
  Bell,
  FileCheck2,
  Mail,
  MessageCircle,
  Copy,
  Check,
} from "lucide-react";

import { Seo } from "../components/Seo";
import { siteConfig } from "../config/site";
import { useAuth } from "../auth/AuthProvider";
import { useAuthGuard } from "../auth/useAuthGuard";
import { CmsSlot } from "../components/cms/CmsBlocks";
import { fetchMyCareerApplications, fetchPublicCareerForms, type MyCareerApplication } from "../services/careersService";
import type { CareerForm } from "../services/platformService";

function isRecent(iso: string) {
  const t = new Date(iso).getTime();
  if (!Number.isFinite(t)) return false;
  return Date.now() - t < 48 * 60 * 60 * 1000;
}

export function Careers() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { isAuthed } = useAuth();
  const { guardNavigate } = useAuthGuard();

  const [forms, setForms] = useState<CareerForm[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [q, setQ] = useState("");
  const [department, setDepartment] = useState("all");
  const [myApps, setMyApps] = useState<MyCareerApplication[]>([]);
  const [copiedFormId, setCopiedFormId] = useState<number | null>(null);

  function copyFormShareLink(form: CareerForm) {
    const slugOrId = form.slug || form.id;
    const url = `${window.location.origin}/careers/apply/${slugOrId}`;
    navigator.clipboard?.writeText(url).catch(() => undefined);
    setCopiedFormId(form.id);
    window.setTimeout(() => setCopiedFormId((curr) => (curr === form.id ? null : curr)), 2000);
  }

  // If linked with ?form=<id>, route directly to the login-gated fill-up page
  useEffect(() => {
    const formParam = searchParams.get("form");
    if (formParam) {
      guardNavigate(`/careers/apply/${encodeURIComponent(formParam)}`);
    }
  }, [searchParams, guardNavigate]);

  useEffect(() => {
    let mounted = true;
    setLoading(true);
    fetchPublicCareerForms()
      .then((r) => {
        if (!mounted) return;
        setForms(r.items ?? []);
      })
      .catch((e: any) => {
        if (!mounted) return;
        setError(e?.message ?? "Failed to load open career forms");
      })
      .finally(() => {
        if (mounted) setLoading(false);
      });
    return () => {
      mounted = false;
    };
  }, []);

  useEffect(() => {
    if (!isAuthed) {
      setMyApps([]);
      return;
    }
    fetchMyCareerApplications()
      .then((r) => setMyApps(r.items ?? []))
      .catch(() => setMyApps([]));
  }, [isAuthed]);

  const myStatusByFormId = useMemo(() => {
    const map: Record<number, string> = {};
    for (const a of myApps) {
      if (a.form_id && !map[a.form_id]) map[a.form_id] = a.status;
    }
    return map;
  }, [myApps]);

  const departments = useMemo(() => {
    const set = new Set<string>();
    forms.forEach((f) => {
      const hasRoleDepts = Array.isArray(f.roles) && f.roles.some((r) => r.isActive && r.department?.trim());
      if (hasRoleDepts) {
        f.roles.forEach((r) => {
          if (r.isActive && r.department?.trim()) set.add(r.department.trim());
        });
      } else if (f.department?.trim()) {
        set.add(f.department.trim());
      }
    });
    return Array.from(set).sort();
  }, [forms]);

  const filteredForms = useMemo(() => {
    const queryLower = q.trim().toLowerCase();
    return forms.filter((f) => {
      const hasDept =
        department === "all" ||
        (f.department ?? "").trim() === department ||
        (Array.isArray(f.roles) &&
          f.roles.some((r) => r.isActive && (r.department ?? "").trim() === department));
      if (!hasDept) return false;
      if (!queryLower) return true;
      const roleMatch =
        Array.isArray(f.roles) &&
        f.roles.some(
          (r) =>
            r.isActive &&
            (r.title.toLowerCase().includes(queryLower) ||
              (r.department ?? "").toLowerCase().includes(queryLower))
        );
      return (
        roleMatch ||
        [f.title, f.department, f.employment_type, f.location, f.description]
          .filter(Boolean)
          .some((v) => String(v).toLowerCase().includes(queryLower))
      );
    });
  }, [forms, q, department]);

  const email = siteConfig.contact.email;
  const whatsappDigitsRaw = siteConfig.contact.whatsapp.replace(/\D/g, "");
  const whatsappDigits = whatsappDigitsRaw.length === 10 ? `91${whatsappDigitsRaw}` : whatsappDigitsRaw;

  return (
    <div className="min-h-screen bg-slate-50">
      <Seo
        title="Careers at HZ IT Company — Join Our IT Team in India"
        description="Join HZ IT Company — we're hiring Software Developers, Digital Marketers, UI/UX Designers, Cybersecurity experts and more in India. Apply online or WhatsApp us."
        keywords="IT jobs India, software developer jobs Bihar, digital marketing jobs India, web developer jobs Bihar, UI UX designer jobs India, cybersecurity jobs India, IT company jobs Patna"
        path="/careers"
      />

      {/* Hero */}
      <section className="relative pt-32 pb-16 bg-gradient-to-br from-slate-900 via-blue-950 to-blue-900 text-white overflow-hidden">
        <div className="absolute inset-0 pointer-events-none">
          <div className="absolute top-1/4 right-1/4 w-96 h-96 bg-blue-500/15 rounded-full blur-3xl" />
          <div className="absolute bottom-1/4 left-1/4 w-80 h-80 bg-indigo-400/10 rounded-full blur-3xl" />
        </div>

        <div className="relative z-10 max-w-6xl mx-auto px-4 sm:px-6 lg:px-8">
          <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} className="max-w-3xl">
            <div className="inline-flex items-center gap-2 rounded-full bg-white/10 border border-white/15 px-3.5 py-1.5 text-xs font-semibold text-blue-200 mb-4">
              <Sparkles size={13} />
              {forms.length > 0 ? `${forms.length} Live Career Form${forms.length > 1 ? "s" : ""} Open` : "Careers at HZ IT Company"}
            </div>
            <h1 className="text-4xl md:text-5xl font-bold font-poppins tracking-tight">
              Find Your Role &amp; Apply Online
            </h1>
            <p className="mt-4 text-base md:text-lg text-blue-100/85">
              Choose the opening that matches your skills, sign in, and submit your application with your Resume &amp; CV.
            </p>
            <div className="mt-6 flex flex-wrap gap-3">
              <Link
                to="/notifications"
                className="inline-flex items-center gap-2 rounded-xl bg-white/10 border border-white/20 px-4 py-2.5 text-sm font-semibold text-white hover:bg-white/20 transition-colors"
              >
                <Bell size={16} /> View Hiring &amp; Shortlist Notifications
              </Link>
              {isAuthed ? (
                <button
                  type="button"
                  onClick={() => navigate("/submissions")}
                  className="inline-flex items-center gap-2 rounded-xl bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-blue-500 transition-colors"
                >
                  <FileCheck2 size={16} /> My Applications ({myApps.length})
                </button>
              ) : null}
            </div>
          </motion.div>
        </div>
      </section>

      {/* Main Content */}
      <section className="py-12">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8">
          {/* Search & Filter Bar */}
          <div className="rounded-2xl bg-white border border-slate-200 shadow-sm p-4 sm:p-5 mb-8 flex flex-col gap-3">
            <div className="relative w-full md:max-w-md">
              <Search size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder="Search role, skills, location…"
                className="w-full rounded-xl border border-slate-200 bg-slate-50/60 pl-10 pr-4 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:bg-white focus:border-blue-600 focus:outline-none"
              />
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setDepartment("all")}
                className={`rounded-xl px-3.5 py-2 text-xs font-semibold border transition-colors ${
                  department === "all"
                    ? "bg-blue-600 text-white border-blue-600"
                    : "bg-white text-slate-700 border-slate-200 hover:bg-slate-50"
                }`}
              >
                All Departments
              </button>
              {departments.map((dept) => (
                <button
                  key={dept}
                  type="button"
                  onClick={() => setDepartment(dept)}
                  className={`rounded-xl px-3.5 py-2 text-xs font-semibold border transition-colors ${
                    department === dept
                      ? "bg-blue-600 text-white border-blue-600"
                      : "bg-white text-slate-700 border-slate-200 hover:bg-slate-50"
                  }`}
                >
                  {dept}
                </button>
              ))}
            </div>
          </div>

          {error ? (
            <div className="mb-6 rounded-2xl border border-rose-200 bg-rose-50 px-5 py-4 text-sm text-rose-800">
              {error}
            </div>
          ) : null}

          {loading ? (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              {[1, 2, 3, 4].map((n) => (
                <div key={n} className="h-56 rounded-2xl border border-slate-200 bg-white animate-pulse p-6" />
              ))}
            </div>
          ) : filteredForms.length === 0 ? (
            <div className="rounded-3xl border border-slate-200 bg-white p-12 text-center shadow-sm">
              <Briefcase size={40} className="mx-auto text-slate-300 mb-3" />
              <h2 className="text-xl font-bold text-slate-900 font-poppins">
                {forms.length === 0 ? "No Open Career Forms Right Now" : "No Roles Match Your Search"}
              </h2>
              <p className="mt-2 text-sm text-slate-500 max-w-md mx-auto">
                {forms.length === 0
                  ? "Check our Notifications page for upcoming openings and shortlist announcements, or reach out directly."
                  : "Try clearing your search filter to see all live openings."}
              </p>
              <div className="mt-6 flex flex-wrap justify-center gap-3">
                <Link
                  to="/notifications"
                  className="rounded-xl bg-blue-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-blue-700"
                >
                  Check Notifications
                </Link>
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              {filteredForms.map((form, idx) => {
                const myStatus = myStatusByFormId[form.id];
                const deadlinePassed = form.deadline ? new Date(form.deadline).getTime() < Date.now() : false;
                const recent = isRecent(form.created_at);

                return (
                  <motion.div
                    key={form.id}
                    initial={{ opacity: 0, y: 14 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ delay: Math.min(idx * 0.05, 0.25) }}
                    className="group rounded-2xl border border-slate-200 bg-white p-6 shadow-sm hover:shadow-lg hover:border-blue-300 transition-all flex flex-col justify-between"
                  >
                    <div>
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex flex-wrap items-center gap-2">
                          {recent ? (
                            <span className="inline-flex items-center rounded-full bg-blue-50 border border-blue-200 px-2.5 py-0.5 text-[11px] font-bold text-blue-700 uppercase">
                              New
                            </span>
                          ) : null}
                          {form.department ? (
                            <span className="inline-flex items-center rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-semibold text-slate-700">
                              {form.department}
                            </span>
                          ) : null}
                          {myStatus ? (
                            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 border border-emerald-200 px-2.5 py-0.5 text-xs font-semibold text-emerald-700 capitalize">
                              <CheckCircle2 size={12} /> Applied • {myStatus}
                            </span>
                          ) : null}
                        </div>
                      </div>

                      <h2 className="mt-3 text-xl font-bold text-slate-900 font-poppins group-hover:text-blue-700 transition-colors">
                        {form.title}
                      </h2>

                      <div className="mt-2.5 flex flex-wrap gap-x-4 gap-y-1.5 text-xs text-slate-600">
                        {form.employment_type ? (
                          <span className="inline-flex items-center gap-1">
                            <Briefcase size={13} className="text-slate-400" /> {form.employment_type}
                          </span>
                        ) : null}
                        {form.location ? (
                          <span className="inline-flex items-center gap-1">
                            <MapPin size={13} className="text-slate-400" /> {form.location}
                          </span>
                        ) : null}
                        {form.deadline ? (
                          <span className={`inline-flex items-center gap-1 ${deadlinePassed ? "text-rose-600 font-semibold" : ""}`}>
                            <Clock size={13} />
                            {deadlinePassed
                              ? "Closed"
                              : `Apply by ${new Date(form.deadline).toLocaleDateString("en-IN", { dateStyle: "medium" })}`}
                          </span>
                        ) : null}
                      </div>

                      {form.description ? (
                        <p className="mt-3 text-sm text-slate-600 line-clamp-3 leading-relaxed">{form.description}</p>
                      ) : null}

                      {Array.isArray(form.roles) && form.roles.filter((r) => r.isActive).length > 0 ? (
                        <div className="mt-4">
                          <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-2">
                            {form.roles.filter((r) => r.isActive).length} Roles Available in Dropdown (click a role or open form)
                          </div>
                          <div className="flex flex-wrap gap-1.5 max-h-36 overflow-y-auto pr-1">
                            {form.roles
                              .filter((r) => r.isActive)
                              .map((r) => (
                                <button
                                  key={r.id}
                                  type="button"
                                  disabled={deadlinePassed}
                                  onClick={() =>
                                    guardNavigate(
                                      `/careers/apply/${form.id}?role=${encodeURIComponent(r.title)}`
                                    )
                                  }
                                  className="rounded-lg border border-slate-200 bg-slate-50 hover:border-blue-400 hover:bg-blue-50 hover:text-blue-700 px-2.5 py-1 text-xs font-medium text-slate-700 transition-colors"
                                >
                                  {r.title}
                                </button>
                              ))}
                          </div>
                        </div>
                      ) : null}
                    </div>

                    <div className="mt-6 pt-4 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2.5">
                      <div className="text-xs text-slate-500">
                        Resume &amp; CV required • {(form.fields ?? []).length} question{(form.fields ?? []).length === 1 ? "" : "s"}
                      </div>

                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => copyFormShareLink(form)}
                          title="Copy shareable link for this form"
                          className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 transition-colors"
                        >
                          {copiedFormId === form.id ? (
                            <>
                              <Check size={13} className="text-emerald-600" />
                              <span className="text-emerald-700">Copied</span>
                            </>
                          ) : (
                            <>
                              <Copy size={13} />
                              <span>Copy Link</span>
                            </>
                          )}
                        </button>

                        <button
                          type="button"
                          disabled={deadlinePassed}
                          onClick={() => guardNavigate(`/careers/apply/${form.slug || form.id}`)}
                          className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 px-4 py-2.5 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-50 disabled:cursor-not-allowed shadow-sm transition-all"
                        >
                          {deadlinePassed
                            ? "Closed"
                            : isAuthed
                              ? Array.isArray(form.roles) && form.roles.filter((r) => r.isActive).length > 0
                                ? "Open Form & Choose Role"
                                : "Fill Form"
                              : "Sign In & Apply"}
                          {!deadlinePassed ? <ArrowRight size={14} /> : null}
                        </button>
                      </div>
                    </div>
                  </motion.div>
                );
              })}
            </div>
          )}

          {/* Direct Support Strip */}
          <div className="mt-12 rounded-2xl border border-slate-200 bg-white p-6 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
            <div>
              <h3 className="text-base font-bold text-slate-900 font-poppins">Have questions before applying?</h3>
              <p className="text-xs text-slate-500 mt-0.5">Reach out to our HR team via email or WhatsApp.</p>
            </div>
            <div className="flex flex-wrap gap-3">
              <a
                href={`mailto:${encodeURIComponent(email)}?subject=${encodeURIComponent("Career Inquiry — HZ IT Company")}`}
                className="inline-flex items-center gap-2 rounded-xl border border-slate-200 px-4 py-2.5 text-xs font-semibold text-slate-800 hover:bg-slate-50"
              >
                <Mail size={14} /> Email HR
              </a>
              <a
                href={`https://wa.me/${whatsappDigits}?text=${encodeURIComponent("Hi HZ IT Company, I have a question about careers.")}`}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs font-semibold text-emerald-800 hover:bg-emerald-100"
              >
                <MessageCircle size={14} /> WhatsApp Us
              </a>
            </div>
          </div>
        </div>
      </section>

      <CmsSlot contentKey="page.careers" />
    </div>
  );
}
