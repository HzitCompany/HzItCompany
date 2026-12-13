import { useEffect, useMemo, useState } from "react";
import { Link, useParams, useSearchParams } from "react-router";
import { motion } from "motion/react";
import {
  ArrowLeft,
  Briefcase,
  MapPin,
  Clock,
  Upload,
  FileText,
  CheckCircle2,
  AlertCircle,
  ShieldCheck,
} from "lucide-react";

import { Seo } from "../components/Seo";
import { useAuth } from "../auth/AuthProvider";
import { trackEvent } from "../analytics/track";
import {
  createCareerUploadUrlAuthed,
  fetchPublicCareerForm,
  submitCareerApplyAuthed,
  uploadFileToSignedUrlWithProgress,
} from "../services/careersService";
import type { CareerForm, CareerFormField, CareerFormRole } from "../services/platformService";

const ALLOWED_EXT_REGEX = /\.(pdf|doc|docx)$/i;
const MAX_MB = 10;

export function CareerApply() {
  const { formId } = useParams<{ formId: string }>();
  const [searchParams] = useSearchParams();
  const roleFromQuery = searchParams.get("role") ?? "";
  const { user, isAuthed } = useAuth();

  const [form, setForm] = useState<CareerForm | null>(null);
  const [loadingForm, setLoadingForm] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Selected Role from dropdown (when form has multiple roles)
  const [selectedRole, setSelectedRole] = useState("");

  // Core mandatory applicant fields
  const [fullName, setFullName] = useState(user?.full_name ?? "");
  const [email, setEmail] = useState(user?.email ?? "");
  const [phone, setPhone] = useState("");
  const [message, setMessage] = useState("");
  const [honeypot, setHoneypot] = useState("");

  // Mandatory Resume (File OR Written)
  const [resumeMode, setResumeMode] = useState<"file" | "text">("file");
  const [resumeFile, setResumeFile] = useState<File | null>(null);
  const [resumeText, setResumeText] = useState("");

  // Mandatory CV (Written OR File)
  const [cvMode, setCvMode] = useState<"file" | "text">("text");
  const [cvFile, setCvFile] = useState<File | null>(null);
  const [cvText, setCvText] = useState("");

  // Dynamic custom answers (supports string, boolean, and string[] for multi-select checkboxes)
  const [answers, setAnswers] = useState<Record<string, string | boolean | string[]>>({});

  // Submission state
  const [submitting, setSubmitting] = useState(false);
  const [uploadProgress, setUploadProgress] = useState<string | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitted, setSubmitted] = useState(false);

  useEffect(() => {
    if (user?.full_name && !fullName) setFullName(user.full_name);
    if (user?.email && !email) setEmail(user.email);
  }, [user?.full_name, user?.email, fullName, email]);

  useEffect(() => {
    if (!formId) {
      setLoadError("Invalid career form link.");
      setLoadingForm(false);
      return;
    }

    let mounted = true;
    setLoadingForm(true);
    setLoadError(null);

    fetchPublicCareerForm(formId)
      .then((res) => {
        if (!mounted) return;
        setForm(res.form);
        const activeRoles = Array.isArray(res.form?.roles)
          ? res.form.roles.filter((r) => r && r.isActive)
          : [];
        if (roleFromQuery && activeRoles.length > 0) {
          const match = activeRoles.find(
            (r) => r.title.toLowerCase() === roleFromQuery.trim().toLowerCase()
          );
          if (match) setSelectedRole(match.title);
        }
      })
      .catch((e: any) => {
        if (!mounted) return;
        setLoadError(e?.message ?? "This career form could not be found or is no longer active.");
      })
      .finally(() => {
        if (mounted) setLoadingForm(false);
      });

    return () => {
      mounted = false;
    };
  }, [formId, roleFromQuery]);

  const activeRoles = useMemo(
    () => (Array.isArray(form?.roles) ? form!.roles.filter((r) => r && r.isActive && r.title.trim()) : []),
    [form]
  );

  const groupedRoles = useMemo(() => {
    const groups: Record<string, CareerFormRole[]> = {};
    for (const r of activeRoles) {
      const dept = r.department?.trim() || "Open Positions";
      if (!groups[dept]) groups[dept] = [];
      groups[dept].push(r);
    }
    return groups;
  }, [activeRoles]);

  function validateFile(file: File | null, label: string): string | null {
    if (!file) return `${label} file is required.`;
    if (!ALLOWED_EXT_REGEX.test(file.name)) {
      return `${label} must be a PDF, DOC, or DOCX file.`;
    }
    if (file.size > MAX_MB * 1024 * 1024) {
      return `${label} file must be under ${MAX_MB}MB.`;
    }
    return null;
  }

  async function uploadRequiredFile(kind: "resume" | "cv", file: File): Promise<string> {
    const contentType =
      file.type ||
      (file.name.toLowerCase().endsWith(".pdf")
        ? "application/pdf"
        : file.name.toLowerCase().endsWith(".doc")
          ? "application/msword"
          : "application/vnd.openxmlformats-officedocument.wordprocessingml.document");

    const signed = await createCareerUploadUrlAuthed({
      kind,
      fileName: file.name,
      fileType: contentType,
      fileSize: file.size,
    });

    await uploadFileToSignedUrlWithProgress(signed.signedUrl, file, {
      onProgress: (pct) => setUploadProgress(`Uploading ${kind.toUpperCase()}… ${pct}%`),
    });

    return signed.path;
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!form) return;

    setSubmitError(null);

    if (honeypot.trim().length > 0) {
      setSubmitted(true);
      return;
    }

    if (!isAuthed) {
      setSubmitError("Please sign in first to submit your application.");
      return;
    }

    if (activeRoles.length > 0 && !selectedRole.trim()) {
      return setSubmitError("Please select a job role from the dropdown menu.");
    }

    if (fullName.trim().length < 2) return setSubmitError("Please enter your full name.");
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) return setSubmitError("Please enter a valid email address.");
    if (phone.trim().length < 8) return setSubmitError("Please enter a valid phone number.");

    // Validate Mandatory Resume
    if (resumeMode === "file") {
      const err = validateFile(resumeFile, "Resume");
      if (err) return setSubmitError(err);
    } else if (resumeText.trim().length < 20) {
      return setSubmitError("Please write your Resume (minimum 20 characters) or upload a Resume PDF/DOCX.");
    }

    // Validate Mandatory CV
    if (cvMode === "file") {
      const err = validateFile(cvFile, "CV");
      if (err) return setSubmitError(err);
    } else if (cvText.trim().length < 20) {
      return setSubmitError("Please write your CV (minimum 20 characters) or upload a CV PDF/DOCX.");
    }

    // Validate custom fields
    const fields: CareerFormField[] = Array.isArray(form.fields) ? form.fields : [];
    for (const f of fields) {
      if (f.type === "section") continue;
      const val = answers[f.id];
      if (f.type === "checkbox") {
        if (f.required && val !== true) {
          return setSubmitError(`Please check "${f.label}".`);
        }
        continue;
      }
      if (f.type === "checkboxes") {
        const arr = Array.isArray(val) ? val : [];
        if (f.required && arr.length === 0) {
          return setSubmitError(`Please select at least one option for "${f.label}".`);
        }
        continue;
      }
      const str = typeof val === "string" ? val.trim() : "";
      if (f.required && !str) {
        return setSubmitError(`"${f.label}" is required.`);
      }
      if (str && f.type === "url" && !/^https?:\/\//i.test(str)) {
        return setSubmitError(`"${f.label}" must start with http:// or https://`);
      }
    }

    setSubmitting(true);
    setUploadProgress(null);

    try {
      let resumePath: string | undefined;
      let cvPath: string | undefined;

      if (resumeMode === "file" && resumeFile) {
        setUploadProgress("Preparing Resume upload…");
        resumePath = await uploadRequiredFile("resume", resumeFile);
      }

      if (cvMode === "file" && cvFile) {
        setUploadProgress("Preparing CV upload…");
        cvPath = await uploadRequiredFile("cv", cvFile);
      }

      setUploadProgress("Submitting application…");

      await submitCareerApplyAuthed({
        formId: form.id,
        selectedRole: activeRoles.length > 0 ? selectedRole.trim() : form.title,
        fullName: fullName.trim(),
        email: email.trim(),
        phone: phone.trim(),
        position: activeRoles.length > 0 ? selectedRole.trim() : form.title,
        resumeMode,
        resumePath,
        resumeText: resumeMode === "text" ? resumeText.trim() : undefined,
        cvMode,
        cvPath,
        cvText: cvMode === "text" ? cvText.trim() : undefined,
        answers,
        message: message.trim() || undefined,
        honeypot: honeypot || undefined,
      });

      trackEvent("career_submit", { result: "success", formId: String(form.id) });
      setSubmitted(true);
      window.scrollTo({ top: 0, behavior: "smooth" });
    } catch (err: any) {
      setSubmitError(err?.message ?? "Something went wrong. Please try again.");
      trackEvent("career_submit", { result: "error" });
    } finally {
      setSubmitting(false);
      setUploadProgress(null);
    }
  }

  return (
    <div className="min-h-screen bg-slate-100">
      <Seo
        title={form ? `Apply: ${form.title}` : "Career Application"}
        description="Complete and submit your career application securely."
        path={`/careers/apply/${formId ?? ""}`}
      />

      {/* Compact Top Header */}
      <section className="pt-28 pb-10 bg-gradient-to-br from-slate-900 via-blue-950 to-blue-900 text-white">
        <div className="max-w-3xl mx-auto px-4 sm:px-6 lg:px-8">
          <Link
            to="/careers"
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-blue-200 hover:text-white mb-3"
          >
            <ArrowLeft size={14} /> Back to All Career Forms
          </Link>
          <div className="text-xs font-semibold uppercase tracking-wider text-blue-300">
            HZ IT Company • Official Recruitment Form
          </div>
        </div>
      </section>

      <section className="-mt-6 pb-16">
        <div className="max-w-3xl mx-auto px-4 sm:px-6 lg:px-8">
          {loadingForm ? (
            <div className="rounded-2xl bg-white border border-slate-200 p-8 shadow-sm text-center text-sm text-slate-500">
              Loading application form…
            </div>
          ) : loadError || !form ? (
            <div className="rounded-2xl bg-white border border-rose-200 p-8 shadow-sm text-center">
              <AlertCircle size={36} className="mx-auto text-rose-500 mb-3" />
              <h2 className="text-lg font-bold text-slate-900">Form Unavailable</h2>
              <p className="mt-1 text-sm text-slate-600">{loadError ?? "Form not found."}</p>
              <Link
                to="/careers"
                className="mt-5 inline-flex items-center gap-2 rounded-xl bg-blue-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-blue-700"
              >
                Browse Open Positions
              </Link>
            </div>
          ) : submitted ? (
            <motion.div
              initial={{ opacity: 0, scale: 0.96 }}
              animate={{ opacity: 1, scale: 1 }}
              className="rounded-3xl bg-white border border-emerald-200 p-10 shadow-xl text-center"
            >
              <div className="w-20 h-20 rounded-full bg-emerald-100 flex items-center justify-center mx-auto mb-5 ring-4 ring-emerald-400/25">
                <CheckCircle2 size={40} className="text-emerald-600" />
              </div>
              <h2 className="text-2xl font-bold text-slate-900 font-poppins">Application Submitted!</h2>
              <p className="mt-2 text-sm text-slate-600 max-w-md mx-auto">
                Your application for <strong>{selectedRole || form.title}</strong> ({form.title}) has been securely received. Your Resume and CV are private and visible only to our hiring team.
              </p>
              <div className="mt-7 flex flex-col sm:flex-row gap-3 justify-center">
                <Link
                  to="/submissions"
                  className="rounded-xl bg-blue-600 px-6 py-3 text-sm font-semibold text-white hover:bg-blue-700"
                >
                  Track My Application Status
                </Link>
                <Link
                  to="/careers"
                  className="rounded-xl border border-slate-200 px-6 py-3 text-sm font-semibold text-slate-700 hover:bg-slate-50"
                >
                  Browse More Openings
                </Link>
              </div>
            </motion.div>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-4" noValidate>
              {/* Google-Forms-style Header Card */}
              <div className="rounded-2xl bg-white border border-slate-200 shadow-sm overflow-hidden">
                <div className="h-2.5 bg-gradient-to-r from-blue-600 via-indigo-600 to-violet-600" />
                <div className="p-6 sm:p-8">
                  <h1 className="text-2xl sm:text-3xl font-bold text-slate-900 font-poppins tracking-tight">
                    {form.title}
                  </h1>
                  {form.description ? (
                    <p className="mt-2.5 text-sm text-slate-600 leading-relaxed">{form.description}</p>
                  ) : null}

                  <div className="mt-4 flex flex-wrap gap-2 text-xs text-slate-600">
                    {activeRoles.length > 0 ? (
                      <span className="inline-flex items-center gap-1 rounded-full bg-blue-50 border border-blue-200 px-3 py-1 font-semibold text-blue-800">
                        <Briefcase size={12} /> {activeRoles.length} Roles in Dropdown
                      </span>
                    ) : null}
                    {form.department ? (
                      <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-3 py-1">
                        {form.department}
                      </span>
                    ) : null}
                    {form.employment_type ? (
                      <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-3 py-1">
                        {form.employment_type}
                      </span>
                    ) : null}
                    {form.location ? (
                      <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-3 py-1">
                        <MapPin size={12} /> {form.location}
                      </span>
                    ) : null}
                    {form.deadline ? (
                      <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 border border-amber-200 px-3 py-1 text-amber-800">
                        <Clock size={12} /> Deadline: {new Date(form.deadline).toLocaleDateString("en-IN", { dateStyle: "medium" })}
                      </span>
                    ) : null}
                  </div>

                  <div className="mt-4 pt-4 border-t border-slate-100 flex items-center gap-2 text-xs text-emerald-800">
                    <ShieldCheck size={16} className="text-emerald-600 shrink-0" />
                    <span>Private &amp; secure submission — your Resume, CV, and contact info are only visible to HZ IT Company admins.</span>
                  </div>
                </div>
              </div>

              {/* Honeypot */}
              <div className="sr-only" aria-hidden="true">
                <label htmlFor="hp_site">Website</label>
                <input id="hp_site" type="text" tabIndex={-1} autoComplete="off" value={honeypot} onChange={(e) => setHoneypot(e.target.value)} />
              </div>

              {submitError ? (
                <div className="rounded-2xl border border-rose-200 bg-rose-50 px-5 py-4 text-sm text-rose-800 flex items-center gap-2 shadow-sm">
                  <AlertCircle size={16} className="shrink-0" />
                  <span>{submitError}</span>
                </div>
              ) : null}

              {/* Google-Forms-style Role Dropdown Card */}
              {activeRoles.length > 0 ? (
                <div className="rounded-2xl bg-white border border-slate-200 shadow-sm p-6">
                  <label htmlFor="roleSelect" className="block text-sm font-bold text-slate-900 mb-1">
                    Select Job Role you are applying for <span className="text-rose-500">*</span>
                  </label>
                  <p className="text-xs text-slate-500 mb-3">
                    Choose your preferred position from the dropdown menu ({Object.keys(groupedRoles).length} departments, {activeRoles.length} openings).
                  </p>
                  <select
                    id="roleSelect"
                    required
                    value={selectedRole}
                    onChange={(e) => setSelectedRole(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 bg-white px-4 py-3 text-sm font-medium text-slate-900 focus:border-blue-600 focus:ring-2 focus:ring-blue-600/15 outline-none"
                  >
                    <option value="">— Select a job role from dropdown —</option>
                    {Object.entries(groupedRoles).map(([dept, roles]) => (
                      <optgroup key={dept} label={dept}>
                        {roles.map((r) => (
                          <option key={r.id} value={r.title}>
                            {r.title}
                            {r.vacancies && r.vacancies > 1 ? ` (${r.vacancies} openings)` : ""}
                          </option>
                        ))}
                      </optgroup>
                    ))}
                  </select>
                </div>
              ) : null}

              {/* Candidate Details Card */}
              <div className="rounded-2xl bg-white border border-slate-200 shadow-sm p-6 space-y-4">
                <h2 className="text-base font-bold text-slate-900 font-poppins">
                  Candidate Information <span className="text-xs font-normal text-rose-600">* Required</span>
                </h2>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="sm:col-span-2">
                    <label htmlFor="fullName" className="block text-sm font-medium text-slate-700 mb-1.5">
                      Full Name <span className="text-rose-500">*</span>
                    </label>
                    <input
                      id="fullName"
                      type="text"
                      required
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                      placeholder="Your full name"
                      className="w-full rounded-xl border border-slate-300 px-4 py-2.5 text-sm text-slate-900 focus:border-blue-600 focus:ring-2 focus:ring-blue-600/15 outline-none"
                    />
                  </div>
                  <div>
                    <label htmlFor="email" className="block text-sm font-medium text-slate-700 mb-1.5">
                      Email ID <span className="text-rose-500">*</span>
                    </label>
                    <input
                      id="email"
                      type="email"
                      required
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="you@example.com"
                      className="w-full rounded-xl border border-slate-300 px-4 py-2.5 text-sm text-slate-900 focus:border-blue-600 focus:ring-2 focus:ring-blue-600/15 outline-none"
                    />
                  </div>
                  <div>
                    <label htmlFor="phone" className="block text-sm font-medium text-slate-700 mb-1.5">
                      Phone Number <span className="text-rose-500">*</span>
                    </label>
                    <input
                      id="phone"
                      type="tel"
                      required
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      placeholder="+91 98765 43210"
                      className="w-full rounded-xl border border-slate-300 px-4 py-2.5 text-sm text-slate-900 focus:border-blue-600 focus:ring-2 focus:ring-blue-600/15 outline-none"
                    />
                  </div>
                </div>
              </div>

              {/* Mandatory Resume & CV Card */}
              <div className="rounded-2xl bg-white border border-slate-200 shadow-sm p-6 space-y-4">
                <h2 className="text-base font-bold text-slate-900 font-poppins">
                  Resume &amp; CV <span className="text-xs font-semibold text-rose-600">(Both Mandatory)</span>
                </h2>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {/* Resume */}
                  <div className="rounded-2xl border border-slate-200 bg-slate-50/70 p-4 space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-bold text-slate-900">
                        Resume <span className="text-rose-500">*</span>
                      </span>
                      <div className="inline-flex rounded-lg bg-white border border-slate-200 p-0.5 text-xs">
                        <button
                          type="button"
                          onClick={() => setResumeMode("file")}
                          className={`px-2.5 py-1 rounded-md font-semibold transition-colors ${
                            resumeMode === "file" ? "bg-blue-600 text-white" : "text-slate-600 hover:text-slate-900"
                          }`}
                        >
                          PDF / DOCX
                        </button>
                        <button
                          type="button"
                          onClick={() => setResumeMode("text")}
                          className={`px-2.5 py-1 rounded-md font-semibold transition-colors ${
                            resumeMode === "text" ? "bg-blue-600 text-white" : "text-slate-600 hover:text-slate-900"
                          }`}
                        >
                          Written Form
                        </button>
                      </div>
                    </div>

                    {resumeMode === "file" ? (
                      <label className="flex flex-col items-center justify-center min-h-[140px] rounded-xl border-2 border-dashed border-slate-300 bg-white hover:border-blue-400 cursor-pointer p-4 text-center transition-colors">
                        <input
                          type="file"
                          accept=".pdf,.doc,.docx,application/pdf,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
                          className="sr-only"
                          onChange={(e) => setResumeFile(e.target.files?.[0] ?? null)}
                        />
                        {resumeFile ? (
                          <>
                            <CheckCircle2 size={24} className="text-emerald-600 mb-1.5" />
                            <div className="text-xs font-semibold text-emerald-700 break-all">{resumeFile.name}</div>
                            <div className="text-[11px] text-slate-500 mt-0.5">
                              {(resumeFile.size / 1024).toFixed(0)} KB • Click to replace
                            </div>
                          </>
                        ) : (
                          <>
                            <Upload size={22} className="text-blue-600 mb-1.5" />
                            <div className="text-xs font-semibold text-slate-800">Upload Resume</div>
                            <div className="text-[11px] text-slate-400 mt-0.5">PDF, DOC, DOCX (max {MAX_MB}MB)</div>
                          </>
                        )}
                      </label>
                    ) : (
                      <textarea
                        rows={6}
                        value={resumeText}
                        onChange={(e) => setResumeText(e.target.value)}
                        placeholder="Write your Resume summary, skills, education, and experience…"
                        className="w-full rounded-xl border border-slate-300 bg-white p-3 text-sm text-slate-900 focus:border-blue-600 outline-none resize-y"
                      />
                    )}
                  </div>

                  {/* CV */}
                  <div className="rounded-2xl border border-slate-200 bg-slate-50/70 p-4 space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-bold text-slate-900">
                        CV <span className="text-rose-500">*</span>
                      </span>
                      <div className="inline-flex rounded-lg bg-white border border-slate-200 p-0.5 text-xs">
                        <button
                          type="button"
                          onClick={() => setCvMode("text")}
                          className={`px-2.5 py-1 rounded-md font-semibold transition-colors ${
                            cvMode === "text" ? "bg-indigo-600 text-white" : "text-slate-600 hover:text-slate-900"
                          }`}
                        >
                          Written Form
                        </button>
                        <button
                          type="button"
                          onClick={() => setCvMode("file")}
                          className={`px-2.5 py-1 rounded-md font-semibold transition-colors ${
                            cvMode === "file" ? "bg-indigo-600 text-white" : "text-slate-600 hover:text-slate-900"
                          }`}
                        >
                          PDF / DOCX
                        </button>
                      </div>
                    </div>

                    {cvMode === "file" ? (
                      <label className="flex flex-col items-center justify-center min-h-[140px] rounded-xl border-2 border-dashed border-slate-300 bg-white hover:border-indigo-400 cursor-pointer p-4 text-center transition-colors">
                        <input
                          type="file"
                          accept=".pdf,.doc,.docx,application/pdf,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
                          className="sr-only"
                          onChange={(e) => setCvFile(e.target.files?.[0] ?? null)}
                        />
                        {cvFile ? (
                          <>
                            <CheckCircle2 size={24} className="text-emerald-600 mb-1.5" />
                            <div className="text-xs font-semibold text-emerald-700 break-all">{cvFile.name}</div>
                            <div className="text-[11px] text-slate-500 mt-0.5">
                              {(cvFile.size / 1024).toFixed(0)} KB • Click to replace
                            </div>
                          </>
                        ) : (
                          <>
                            <FileText size={22} className="text-indigo-600 mb-1.5" />
                            <div className="text-xs font-semibold text-slate-800">Upload CV (PDF / DOCX)</div>
                            <div className="text-[11px] text-slate-400 mt-0.5">PDF, DOC, DOCX (max {MAX_MB}MB)</div>
                          </>
                        )}
                      </label>
                    ) : (
                      <textarea
                        rows={6}
                        value={cvText}
                        onChange={(e) => setCvText(e.target.value)}
                        placeholder="Write your detailed CV (academic history, projects, certifications, achievements)…"
                        className="w-full rounded-xl border border-slate-300 bg-white p-3 text-sm text-slate-900 focus:border-indigo-600 outline-none resize-y"
                      />
                    )}
                  </div>
                </div>
              </div>

              {/* Dynamic Google-Forms-style Question Cards */}
              {Array.isArray(form.fields) &&
                form.fields.map((field) => {
                  if (field.type === "section") {
                    return (
                      <div key={field.id} className="rounded-2xl bg-blue-950 text-white px-6 py-4 shadow-sm">
                        <h3 className="text-base font-bold font-poppins">{field.label}</h3>
                        {field.helpText ? <p className="text-xs text-blue-200 mt-1">{field.helpText}</p> : null}
                      </div>
                    );
                  }

                  const val = answers[field.id];
                  const arrVal = Array.isArray(val) ? val : [];

                  return (
                    <div key={field.id} className="rounded-2xl bg-white border border-slate-200 shadow-sm p-6">
                      {field.type !== "checkbox" ? (
                        <label className="block text-sm font-semibold text-slate-900 mb-2">
                          {field.label} {field.required ? <span className="text-rose-500">*</span> : null}
                        </label>
                      ) : null}

                      {field.type === "textarea" ? (
                        <textarea
                          rows={4}
                          required={field.required}
                          placeholder={field.placeholder || "Your answer"}
                          value={typeof val === "string" ? val : ""}
                          onChange={(e) => setAnswers((a) => ({ ...a, [field.id]: e.target.value }))}
                          className="w-full rounded-xl border border-slate-300 px-4 py-2.5 text-sm text-slate-900 focus:border-blue-600 focus:ring-2 focus:ring-blue-600/15 outline-none resize-y"
                        />
                      ) : field.type === "select" ? (
                        <select
                          required={field.required}
                          value={typeof val === "string" ? val : ""}
                          onChange={(e) => setAnswers((a) => ({ ...a, [field.id]: e.target.value }))}
                          className="w-full rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm text-slate-900 focus:border-blue-600 outline-none"
                        >
                          <option value="">Choose an option…</option>
                          {(field.options ?? []).map((opt) => (
                            <option key={opt} value={opt}>
                              {opt}
                            </option>
                          ))}
                        </select>
                      ) : field.type === "radio" ? (
                        <div className="space-y-2 pt-1">
                          {(field.options ?? []).map((opt) => (
                            <label
                              key={opt}
                              className={`flex items-center gap-3 rounded-xl border px-4 py-2.5 text-sm cursor-pointer transition-colors ${
                                val === opt
                                  ? "border-blue-600 bg-blue-50 text-blue-900 font-medium"
                                  : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                              }`}
                            >
                              <input
                                type="radio"
                                name={field.id}
                                value={opt}
                                checked={val === opt}
                                onChange={() => setAnswers((a) => ({ ...a, [field.id]: opt }))}
                              />
                              <span>{opt}</span>
                            </label>
                          ))}
                        </div>
                      ) : field.type === "checkboxes" ? (
                        <div className="space-y-2 pt-1">
                          {(field.options ?? []).map((opt) => {
                            const checked = arrVal.includes(opt);
                            return (
                              <label
                                key={opt}
                                className={`flex items-center gap-3 rounded-xl border px-4 py-2.5 text-sm cursor-pointer transition-colors ${
                                  checked
                                    ? "border-blue-600 bg-blue-50 text-blue-900 font-medium"
                                    : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                                }`}
                              >
                                <input
                                  type="checkbox"
                                  checked={checked}
                                  onChange={(e) => {
                                    const next = e.target.checked
                                      ? [...arrVal, opt]
                                      : arrVal.filter((item) => item !== opt);
                                    setAnswers((a) => ({ ...a, [field.id]: next }));
                                  }}
                                />
                                <span>{opt}</span>
                              </label>
                            );
                          })}
                        </div>
                      ) : field.type === "scale" ? (
                        <div className="flex flex-wrap gap-2 pt-1">
                          {["1", "2", "3", "4", "5"].map((n) => (
                            <button
                              key={n}
                              type="button"
                              onClick={() => setAnswers((a) => ({ ...a, [field.id]: n }))}
                              className={`h-11 w-12 rounded-xl border text-sm font-bold transition-all ${
                                val === n
                                  ? "border-blue-600 bg-blue-600 text-white shadow-sm"
                                  : "border-slate-200 bg-white text-slate-700 hover:border-blue-300"
                              }`}
                            >
                              {n}
                            </button>
                          ))}
                        </div>
                      ) : field.type === "checkbox" ? (
                        <label className="flex items-center gap-3 rounded-xl border border-slate-200 bg-slate-50/70 px-4 py-3 cursor-pointer w-full">
                          <input
                            type="checkbox"
                            checked={val === true}
                            onChange={(e) => setAnswers((a) => ({ ...a, [field.id]: e.target.checked }))}
                          />
                          <span className="text-sm font-medium text-slate-800">
                            {field.label} {field.required ? <span className="text-rose-500">*</span> : null}
                          </span>
                        </label>
                      ) : (
                        <input
                          type={
                            field.type === "url"
                              ? "url"
                              : field.type === "number"
                                ? "number"
                                : field.type === "date"
                                  ? "date"
                                  : "text"
                          }
                          required={field.required}
                          placeholder={field.placeholder || "Your answer"}
                          value={typeof val === "string" ? val : ""}
                          onChange={(e) => setAnswers((a) => ({ ...a, [field.id]: e.target.value }))}
                          className="w-full rounded-xl border border-slate-300 px-4 py-2.5 text-sm text-slate-900 focus:border-blue-600 focus:ring-2 focus:ring-blue-600/15 outline-none"
                        />
                      )}

                      {field.helpText ? <p className="mt-1.5 text-xs text-slate-500">{field.helpText}</p> : null}
                    </div>
                  );
                })}

              {/* Optional Cover Note Card */}
              <div className="rounded-2xl bg-white border border-slate-200 shadow-sm p-6">
                <label htmlFor="note" className="block text-sm font-semibold text-slate-900 mb-1.5">
                  Additional Note (Optional)
                </label>
                <textarea
                  id="note"
                  rows={3}
                  value={message}
                  onChange={(e) => setMessage(e.target.value)}
                  placeholder="Anything else you'd like our hiring team to know…"
                  className="w-full rounded-xl border border-slate-300 px-4 py-2.5 text-sm text-slate-900 focus:border-blue-600 outline-none resize-y"
                />
              </div>

              <button
                type="submit"
                disabled={submitting}
                className="w-full rounded-2xl bg-gradient-to-r from-blue-600 to-indigo-600 py-4 text-sm font-bold text-white shadow-lg hover:shadow-xl hover:brightness-105 disabled:opacity-60 transition-all"
              >
                {submitting
                  ? uploadProgress || "Submitting Application…"
                  : `Submit Application${selectedRole ? ` — ${selectedRole}` : ""}`}
              </button>
            </form>
          )}
        </div>
      </section>
    </div>
  );
}
