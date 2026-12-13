import { useEffect, useState } from "react";
import { Link, useParams } from "react-router";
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
import type { CareerForm, CareerFormField } from "../services/platformService";

const ALLOWED_EXT_REGEX = /\.(pdf|doc|docx)$/i;
const MAX_MB = 10;

export function CareerApply() {
  const { formId } = useParams<{ formId: string }>();
  const { user, isAuthed } = useAuth();

  const [form, setForm] = useState<CareerForm | null>(null);
  const [loadingForm, setLoadingForm] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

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

  // Dynamic custom answers
  const [answers, setAnswers] = useState<Record<string, string | boolean>>({});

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
  }, [formId]);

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
      const val = answers[f.id];
      if (f.type === "checkbox") {
        if (f.required && val !== true) {
          return setSubmitError(`Please check "${f.label}".`);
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
        fullName: fullName.trim(),
        email: email.trim(),
        phone: phone.trim(),
        position: form.title,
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
    <div className="min-h-screen bg-slate-50">
      <Seo
        title={form ? `Apply: ${form.title}` : "Career Application"}
        description="Complete and submit your career application securely."
        path={`/careers/apply/${formId ?? ""}`}
      />

      {/* Compact Top Header */}
      <section className="pt-32 pb-12 bg-gradient-to-br from-slate-900 via-blue-950 to-blue-900 text-white">
        <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8">
          <Link
            to="/careers"
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-blue-200 hover:text-white mb-4"
          >
            <ArrowLeft size={14} /> Back to All Career Forms
          </Link>

          {loadingForm ? (
            <div className="h-16 w-72 rounded-xl bg-white/10 animate-pulse" />
          ) : form ? (
            <div>
              <h1 className="text-3xl md:text-4xl font-bold font-poppins tracking-tight">{form.title}</h1>
              <div className="mt-3 flex flex-wrap gap-3 text-xs text-blue-100/85">
                {form.department ? (
                  <span className="inline-flex items-center gap-1 rounded-full bg-white/10 px-3 py-1">
                    {form.department}
                  </span>
                ) : null}
                {form.employment_type ? (
                  <span className="inline-flex items-center gap-1 rounded-full bg-white/10 px-3 py-1">
                    <Briefcase size={12} /> {form.employment_type}
                  </span>
                ) : null}
                {form.location ? (
                  <span className="inline-flex items-center gap-1 rounded-full bg-white/10 px-3 py-1">
                    <MapPin size={12} /> {form.location}
                  </span>
                ) : null}
                {form.deadline ? (
                  <span className="inline-flex items-center gap-1 rounded-full bg-white/10 px-3 py-1">
                    <Clock size={12} /> Deadline: {new Date(form.deadline).toLocaleDateString("en-IN", { dateStyle: "medium" })}
                  </span>
                ) : null}
              </div>
              {form.description ? <p className="mt-4 text-sm text-blue-100/85 max-w-2xl leading-relaxed">{form.description}</p> : null}
            </div>
          ) : null}
        </div>
      </section>

      <section className="py-10">
        <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8">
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
                Your application for <strong>{form.title}</strong> has been securely received. Your Resume and CV are private and visible only to our hiring team.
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
            <form onSubmit={handleSubmit} className="rounded-3xl bg-white border border-slate-200 shadow-lg p-6 sm:p-8 space-y-7" noValidate>
              {/* Privacy notice */}
              <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 px-4 py-3 flex items-center gap-3 text-xs text-emerald-900">
                <ShieldCheck size={18} className="text-emerald-600 shrink-0" />
                <span>
                  Your Resume, CV, and personal contact details are encrypted in transit and stored privately — accessible only to authorized HZ IT Company admins.
                </span>
              </div>

              {/* Honeypot */}
              <div className="sr-only" aria-hidden="true">
                <label htmlFor="hp_site">Website</label>
                <input id="hp_site" type="text" tabIndex={-1} autoComplete="off" value={honeypot} onChange={(e) => setHoneypot(e.target.value)} />
              </div>

              {submitError ? (
                <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800 flex items-center gap-2">
                  <AlertCircle size={16} className="shrink-0" />
                  <span>{submitError}</span>
                </div>
              ) : null}

              {/* Step 1: Mandatory Personal Info */}
              <div>
                <h2 className="text-base font-bold text-slate-900 font-poppins pb-2 border-b border-slate-100">
                  1. Candidate Information <span className="text-xs font-normal text-slate-500">(Required)</span>
                </h2>
                <div className="mt-4 grid grid-cols-1 sm:grid-cols-2 gap-4">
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

              {/* Step 2: Mandatory Resume & CV */}
              <div>
                <h2 className="text-base font-bold text-slate-900 font-poppins pb-2 border-b border-slate-100">
                  2. Resume &amp; CV <span className="text-xs font-normal text-rose-600 font-semibold">(Both Mandatory)</span>
                </h2>

                <div className="mt-4 grid grid-cols-1 md:grid-cols-2 gap-5">
                  {/* Resume Block */}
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
                        placeholder="Write your Resume summary, skills, education, and experience here…"
                        className="w-full rounded-xl border border-slate-300 bg-white p-3 text-sm text-slate-900 focus:border-blue-600 outline-none resize-y"
                      />
                    )}
                  </div>

                  {/* CV Block */}
                  <div className="rounded-2xl border border-slate-200 bg-slate-50/70 p-4 space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-bold text-slate-900">
                        CV (Curriculum Vitae) <span className="text-rose-500">*</span>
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
                        placeholder="Write your detailed CV here (academic history, projects, certifications, achievements)…"
                        className="w-full rounded-xl border border-slate-300 bg-white p-3 text-sm text-slate-900 focus:border-indigo-600 outline-none resize-y"
                      />
                    )}
                  </div>
                </div>
              </div>

              {/* Step 3: Admin Custom Fields */}
              {Array.isArray(form.fields) && form.fields.length > 0 ? (
                <div>
                  <h2 className="text-base font-bold text-slate-900 font-poppins pb-2 border-b border-slate-100">
                    3. Role-Specific Questions
                  </h2>
                  <div className="mt-4 space-y-4">
                    {form.fields.map((field) => {
                      const val = answers[field.id];
                      return (
                        <div key={field.id}>
                          {field.type !== "checkbox" ? (
                            <label className="block text-sm font-medium text-slate-700 mb-1.5">
                              {field.label} {field.required ? <span className="text-rose-500">*</span> : null}
                            </label>
                          ) : null}

                          {field.type === "textarea" ? (
                            <textarea
                              rows={4}
                              required={field.required}
                              placeholder={field.placeholder}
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
                              <option value="">Select an option…</option>
                              {(field.options ?? []).map((opt) => (
                                <option key={opt} value={opt}>
                                  {opt}
                                </option>
                              ))}
                            </select>
                          ) : field.type === "radio" ? (
                            <div className="flex flex-wrap gap-3 pt-1">
                              {(field.options ?? []).map((opt) => (
                                <label
                                  key={opt}
                                  className={`inline-flex items-center gap-2 rounded-xl border px-3.5 py-2 text-sm cursor-pointer transition-colors ${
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
                                  {opt}
                                </label>
                              ))}
                            </div>
                          ) : field.type === "checkbox" ? (
                            <label className="inline-flex items-center gap-2.5 rounded-xl border border-slate-200 bg-slate-50/70 px-4 py-3 cursor-pointer w-full">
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
                              type={field.type === "url" ? "url" : field.type === "number" ? "number" : field.type === "date" ? "date" : "text"}
                              required={field.required}
                              placeholder={field.placeholder}
                              value={typeof val === "string" ? val : ""}
                              onChange={(e) => setAnswers((a) => ({ ...a, [field.id]: e.target.value }))}
                              className="w-full rounded-xl border border-slate-300 px-4 py-2.5 text-sm text-slate-900 focus:border-blue-600 focus:ring-2 focus:ring-blue-600/15 outline-none"
                            />
                          )}

                          {field.helpText ? <p className="mt-1 text-xs text-slate-500">{field.helpText}</p> : null}
                        </div>
                      );
                    })}
                  </div>
                </div>
              ) : null}

              {/* Optional Cover Note */}
              <div>
                <label htmlFor="note" className="block text-sm font-medium text-slate-700 mb-1.5">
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
                className="w-full rounded-xl bg-gradient-to-r from-blue-600 to-blue-700 py-3.5 text-sm font-semibold text-white shadow-lg hover:shadow-xl hover:brightness-105 disabled:opacity-60 transition-all"
              >
                {submitting ? uploadProgress || "Submitting Application…" : `Submit Application for ${form.title}`}
              </button>
            </form>
          )}
        </div>
      </section>
    </div>
  );
}
