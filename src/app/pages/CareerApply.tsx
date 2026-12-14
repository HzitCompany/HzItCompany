import { useCallback, useEffect, useMemo, useRef, useState } from "react";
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
  Copy,
  Check,
  Share2,
  Cloud,
  CloudOff,
  RotateCcw,
} from "lucide-react";

import { Seo } from "../components/Seo";
import { useAuth } from "../auth/AuthProvider";
import { trackEvent } from "../analytics/track";
import { supabase } from "../lib/supabase";
import {
  CAREER_DRAFT_ACTIVE_WINDOW_MS,
  createCareerUploadUrlAuthed,
  deleteCareerFormDraft,
  fetchCareerFormDraft,
  fetchPublicCareerForm,
  getLocalCareerDraft,
  removeLocalCareerDraft,
  saveCareerFormDraft,
  saveLocalCareerDraft,
  submitCareerApplyAuthed,
  uploadFileToSignedUrlWithProgress,
  type CareerDraftData,
} from "../services/careersService";
import type { CareerForm, CareerFormField, CareerFormRole } from "../services/platformService";

const ALLOWED_EXT_REGEX = /\.(pdf|doc|docx)$/i;
const ALLOWED_ATTACHMENT_EXT_REGEX = /\.(pdf|doc|docx|png|jpg|jpeg|webp)$/i;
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
  const [attachmentFiles, setAttachmentFiles] = useState<Record<string, File | null>>({});
  const [copiedLink, setCopiedLink] = useState(false);

  // Auto-backup & draft recovery state
  const [savedResumePath, setSavedResumePath] = useState<string | null>(null);
  const [savedResumeName, setSavedResumeName] = useState<string | null>(null);
  const [savedCvPath, setSavedCvPath] = useState<string | null>(null);
  const [savedCvName, setSavedCvName] = useState<string | null>(null);
  const [savedAttachmentMeta, setSavedAttachmentMeta] = useState<
    Record<string, { path?: string; fileName: string }>
  >({});
  const [backupStatus, setBackupStatus] = useState<"idle" | "saving" | "saved" | "offline">("idle");
  const [lastBackupAt, setLastBackupAt] = useState<string | null>(null);
  const [draftNotice, setDraftNotice] = useState<{
    kind: "active" | "resumed";
    updatedAt: string;
    expiresAt: string;
  } | null>(null);
  const [idleMovedNotice, setIdleMovedNotice] = useState(false);

  const draftHydratedRef = useRef(false);
  const userTouchedRef = useRef(false);
  const lastEditAtRef = useRef<number>(Date.now());
  const latestDraftPayloadRef = useRef<CareerDraftData | null>(null);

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

  const selectedDeptAnswer =
    typeof answers["s2_department"] === "string" ? answers["s2_department"].trim() : "";

  const displayedGroupedRoles = useMemo(() => {
    if (selectedDeptAnswer && groupedRoles[selectedDeptAnswer]) {
      return { [selectedDeptAnswer]: groupedRoles[selectedDeptAnswer] };
    }
    return groupedRoles;
  }, [groupedRoles, selectedDeptAnswer]);

  const shareableFormUrl = useMemo(() => {
    if (typeof window === "undefined") return "";
    const slugOrId = form?.slug || form?.id || formId || "";
    return `${window.location.origin}/careers/apply/${slugOrId}`;
  }, [form?.slug, form?.id, formId]);

  function copyShareLink() {
    if (!shareableFormUrl) return;
    navigator.clipboard?.writeText(shareableFormUrl).catch(() => undefined);
    setCopiedLink(true);
    setTimeout(() => setCopiedLink(false), 2000);
  }

  function validateFile(file: File | null, label: string, isAttachment = false): string | null {
    if (!file) return `${label} file is required.`;
    const regex = isAttachment ? ALLOWED_ATTACHMENT_EXT_REGEX : ALLOWED_EXT_REGEX;
    if (!regex.test(file.name)) {
      return isAttachment
        ? `${label} must be a PDF, DOC, DOCX, PNG, JPG, or WEBP file.`
        : `${label} must be a PDF, DOC, or DOCX file.`;
    }
    if (file.size > MAX_MB * 1024 * 1024) {
      return `${label} file must be under ${MAX_MB}MB.`;
    }
    return null;
  }

  function resolveUploadContentType(file: File): string {
    if (file.type) return file.type;
    const lower = file.name.toLowerCase();
    if (lower.endsWith(".pdf")) return "application/pdf";
    if (lower.endsWith(".doc")) return "application/msword";
    if (lower.endsWith(".docx")) return "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
    if (lower.endsWith(".png")) return "image/png";
    if (lower.endsWith(".jpg") || lower.endsWith(".jpeg")) return "image/jpeg";
    if (lower.endsWith(".webp")) return "image/webp";
    return "application/octet-stream";
  }

  const uploadRequiredFile = useCallback(
    async (kind: "resume" | "cv" | "attachment", file: File, label?: string): Promise<string> => {
      const contentType = resolveUploadContentType(file);

      const signed = await createCareerUploadUrlAuthed({
        kind,
        fileName: file.name,
        fileType: contentType,
        fileSize: file.size,
      });

      try {
        await uploadFileToSignedUrlWithProgress(signed.signedUrl, file, {
          contentType,
          onProgress: (pct) => setUploadProgress(`Uploading ${label || kind.toUpperCase()}… ${pct}%`),
        });
      } catch (uploadErr) {
        // Fallback via Supabase JS storage client if raw XHR PUT encounters network/CORS issues
        if (supabase && signed.bucket && signed.path && signed.token) {
          const { error: sbErr } = await supabase.storage
            .from(signed.bucket)
            .uploadToSignedUrl(signed.path, signed.token, file, { contentType });
          if (sbErr) throw sbErr;
        } else {
          throw uploadErr;
        }
      }

      return signed.path;
    },
    []
  );

  // Restore saved auto-backup draft (checks localStorage + backend DB and picks newest)
  useEffect(() => {
    if (!form || !user?.id || !isAuthed) {
      draftHydratedRef.current = Boolean(form);
      return;
    }

    let cancelled = false;
    draftHydratedRef.current = false;

    async function hydrateDraft() {
      const uid = user!.id;
      const fid = form!.id;
      const local = getLocalCareerDraft(uid, fid);
      let remote = null;
      try {
        const res = await fetchCareerFormDraft(fid);
        remote = res?.draft ?? null;
      } catch {
        // Offline or network drop — fall back cleanly to localStorage
      }

      if (cancelled) return;

      const localTs = local ? new Date(local.updated_at).getTime() : 0;
      const remoteTs = remote ? new Date(remote.updated_at).getTime() : 0;
      const chosen = remoteTs > localTs ? remote : local;

      if (chosen && chosen.draft_data) {
        const d = chosen.draft_data;
        if (typeof d.selectedRole === "string" && d.selectedRole) setSelectedRole(d.selectedRole);
        if (typeof d.fullName === "string" && d.fullName) setFullName(d.fullName);
        if (typeof d.email === "string" && d.email) setEmail(d.email);
        if (typeof d.phone === "string" && d.phone) setPhone(d.phone);
        if (typeof d.message === "string") setMessage(d.message);

        if (d.resumeMode === "file" || d.resumeMode === "text") setResumeMode(d.resumeMode);
        if (typeof d.resumeText === "string") setResumeText(d.resumeText);
        if (typeof d.resumePath === "string" && d.resumePath) {
          setSavedResumePath(d.resumePath);
          setSavedResumeName(d.resumeFileName ?? d.resumePath.split("/").pop() ?? "Resume");
        }

        if (d.cvMode === "file" || d.cvMode === "text") setCvMode(d.cvMode);
        if (typeof d.cvText === "string") setCvText(d.cvText);
        if (typeof d.cvPath === "string" && d.cvPath) {
          setSavedCvPath(d.cvPath);
          setSavedCvName(d.cvFileName ?? d.cvPath.split("/").pop() ?? "CV");
        }

        if (d.answers && typeof d.answers === "object") setAnswers(d.answers);
        if (d.attachmentMeta && typeof d.attachmentMeta === "object") setSavedAttachmentMeta(d.attachmentMeta);

        const ageMs = Date.now() - new Date(chosen.updated_at).getTime();
        setDraftNotice({
          kind: ageMs >= CAREER_DRAFT_ACTIVE_WINDOW_MS ? "resumed" : "active",
          updatedAt: chosen.updated_at,
          expiresAt: chosen.expires_at,
        });
        setLastBackupAt(chosen.updated_at);
        setBackupStatus("saved");
        userTouchedRef.current = true;
        lastEditAtRef.current = Date.now();

        // If local draft was newer than remote (e.g. saved while offline), sync it up now
        if (local && localTs > remoteTs) {
          saveCareerFormDraft(fid, d).catch(() => undefined);
        }
      }

      draftHydratedRef.current = true;
    }

    hydrateDraft();
    return () => {
      cancelled = true;
    };
  }, [form?.id, user?.id, isAuthed]);

  // Mark form as edited by user on any input change (so pristine opens don't create empty drafts)
  const draftSnapshot = useMemo<CareerDraftData>(() => {
    const customFieldsList: CareerFormField[] = Array.isArray(form?.fields)
      ? form!.fields.filter((f) => f.type !== "section")
      : [];
    let filled = 0;
    if (selectedRole.trim()) filled += 1;
    if (fullName.trim()) filled += 1;
    if (email.trim()) filled += 1;
    if (phone.trim()) filled += 1;
    if ((resumeMode === "file" && (resumeFile || savedResumePath)) || (resumeMode === "text" && resumeText.trim())) {
      filled += 1;
    }
    if ((cvMode === "file" && (cvFile || savedCvPath)) || (cvMode === "text" && cvText.trim())) {
      filled += 1;
    }
    for (const f of customFieldsList) {
      const v = answers[f.id];
      if (typeof v === "string" && v.trim()) filled += 1;
      else if (v === true) filled += 1;
      else if (Array.isArray(v) && v.length > 0) filled += 1;
      else if (attachmentFiles[f.id] || savedAttachmentMeta[f.id]?.path) filled += 1;
    }

    return {
      selectedRole,
      fullName,
      email,
      phone,
      message,
      resumeMode,
      resumeText,
      resumePath: savedResumePath ?? undefined,
      resumeFileName: savedResumeName ?? resumeFile?.name,
      cvMode,
      cvText,
      cvPath: savedCvPath ?? undefined,
      cvFileName: savedCvName ?? cvFile?.name,
      answers,
      attachmentMeta: savedAttachmentMeta,
      filledCount: filled,
      totalCount: 6 + customFieldsList.length,
    };
  }, [
    form,
    selectedRole,
    fullName,
    email,
    phone,
    message,
    resumeMode,
    resumeText,
    resumeFile,
    savedResumePath,
    savedResumeName,
    cvMode,
    cvText,
    cvFile,
    savedCvPath,
    savedCvName,
    answers,
    attachmentFiles,
    savedAttachmentMeta,
  ]);

  // Track edits & auto-save locally right away + debounce sync to Postgres (for 7 days >= 5 days)
  useEffect(() => {
    if (!draftHydratedRef.current || !form || !user?.id || !isAuthed || submitted) return;

    const hasMeaningfulData =
      Boolean(selectedRole.trim()) ||
      Boolean(phone.trim()) ||
      Boolean(message.trim()) ||
      Boolean(resumeText.trim()) ||
      Boolean(cvText.trim()) ||
      Boolean(savedResumePath) ||
      Boolean(savedCvPath) ||
      Object.keys(answers).length > 0;

    if (!userTouchedRef.current && !hasMeaningfulData) return;
    userTouchedRef.current = true;
    lastEditAtRef.current = Date.now();
    setIdleMovedNotice(false);
    latestDraftPayloadRef.current = draftSnapshot;

    const savedLocal = saveLocalCareerDraft(user.id, form, draftSnapshot);
    if (savedLocal) {
      setLastBackupAt(savedLocal.updated_at);
    }

    if (typeof navigator !== "undefined" && !navigator.onLine) {
      setBackupStatus("offline");
      return;
    }

    setBackupStatus("saving");
    const timer = window.setTimeout(() => {
      saveCareerFormDraft(form.id, draftSnapshot)
        .then((res) => {
          setBackupStatus("saved");
          if (res?.updatedAt) setLastBackupAt(res.updatedAt);
        })
        .catch(() => {
          setBackupStatus("offline");
        });
    }, 1200);

    return () => window.clearTimeout(timer);
  }, [draftSnapshot, form, user?.id, isAuthed, submitted]);

  // When internet connection returns, flush any locally backed-up draft to the server immediately
  useEffect(() => {
    if (!form || !user?.id || !isAuthed || submitted) return;
    const syncOnline = () => {
      const latest = latestDraftPayloadRef.current ?? getLocalCareerDraft(user.id, form.id)?.draft_data;
      if (!latest) return;
      setBackupStatus("saving");
      saveCareerFormDraft(form.id, latest)
        .then((res) => {
          setBackupStatus("saved");
          if (res?.updatedAt) setLastBackupAt(res.updatedAt);
        })
        .catch(() => setBackupStatus("offline"));
    };
    window.addEventListener("online", syncOnline);
    return () => window.removeEventListener("online", syncOnline);
  }, [form?.id, user?.id, isAuthed, submitted]);

  // After 5 minutes of inactivity, notify user that draft is also available under My Submissions ("Not Filled Yet")
  useEffect(() => {
    if (!form || !user?.id || !isAuthed || submitted) return;
    const interval = window.setInterval(() => {
      if (!userTouchedRef.current) return;
      if (Date.now() - lastEditAtRef.current >= CAREER_DRAFT_ACTIVE_WINDOW_MS) {
        setIdleMovedNotice(true);
      }
    }, 15_000);
    return () => window.clearInterval(interval);
  }, [form?.id, user?.id, isAuthed, submitted]);

  async function handleClearDraft() {
    if (!form) return;
    userTouchedRef.current = false;
    setSelectedRole("");
    setPhone("");
    setMessage("");
    setResumeMode("file");
    setResumeFile(null);
    setResumeText("");
    setSavedResumePath(null);
    setSavedResumeName(null);
    setCvMode("text");
    setCvFile(null);
    setCvText("");
    setSavedCvPath(null);
    setSavedCvName(null);
    setAnswers({});
    setAttachmentFiles({});
    setSavedAttachmentMeta({});
    setDraftNotice(null);
    setIdleMovedNotice(false);
    setBackupStatus("idle");
    if (user?.id) removeLocalCareerDraft(user.id, form.id);
    deleteCareerFormDraft(form.id).catch(() => undefined);
  }

  async function handleResumeFilePick(file: File | null) {
    setResumeFile(file);
    setSavedResumePath(null);
    setSavedResumeName(file ? file.name : null);
    if (!file || !isAuthed) return;
    const err = validateFile(file, "Resume");
    if (err) return;
    try {
      const path = await uploadRequiredFile("resume", file);
      setSavedResumePath(path);
      setSavedResumeName(file.name);
      setUploadProgress(null);
    } catch {
      // Keep File in memory so handleSubmit uploads when connection restores
      setUploadProgress(null);
    }
  }

  async function handleCvFilePick(file: File | null) {
    setCvFile(file);
    setSavedCvPath(null);
    setSavedCvName(file ? file.name : null);
    if (!file || !isAuthed) return;
    const err = validateFile(file, "CV");
    if (err) return;
    try {
      const path = await uploadRequiredFile("cv", file);
      setSavedCvPath(path);
      setSavedCvName(file.name);
      setUploadProgress(null);
    } catch {
      setUploadProgress(null);
    }
  }

  async function handleAttachmentPick(field: CareerFormField, file: File | null) {
    setAttachmentFiles((prev) => ({ ...prev, [field.id]: file }));
    if (!file) {
      setSavedAttachmentMeta((prev) => {
        const next = { ...prev };
        delete next[field.id];
        return next;
      });
      setAnswers((prev) => {
        const next = { ...prev };
        delete next[field.id];
        return next;
      });
      return;
    }

    setSavedAttachmentMeta((prev) => ({ ...prev, [field.id]: { fileName: file.name } }));
    if (!isAuthed) return;
    const err = validateFile(file, field.label, true);
    if (err) return;
    try {
      const path = await uploadRequiredFile("attachment", file, field.label);
      setSavedAttachmentMeta((prev) => ({ ...prev, [field.id]: { path, fileName: file.name } }));
      setAnswers((prev) => ({ ...prev, [field.id]: path }));
      setUploadProgress(null);
    } catch {
      setUploadProgress(null);
    }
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
      if (!savedResumePath) {
        const err = validateFile(resumeFile, "Resume");
        if (err) return setSubmitError(err);
      }
    } else if (resumeText.trim().length < 20) {
      return setSubmitError("Please write your Resume (minimum 20 characters) or upload a Resume PDF/DOCX.");
    }

    // Validate Mandatory CV
    if (cvMode === "file") {
      if (!savedCvPath) {
        const err = validateFile(cvFile, "CV");
        if (err) return setSubmitError(err);
      }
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
      if (f.type === "file") {
        const picked = attachmentFiles[f.id] ?? null;
        if (picked) {
          const err = validateFile(picked, f.label, true);
          if (err) return setSubmitError(err);
        } else if (f.required && !(typeof val === "string" && val.trim())) {
          return setSubmitError(`Please upload a file for "${f.label}".`);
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
      let resumePath: string | undefined = savedResumePath ?? undefined;
      let cvPath: string | undefined = savedCvPath ?? undefined;

      if (resumeMode === "file" && !resumePath && resumeFile) {
        setUploadProgress("Preparing Resume upload…");
        resumePath = await uploadRequiredFile("resume", resumeFile);
      }

      if (cvMode === "file" && !cvPath && cvFile) {
        setUploadProgress("Preparing CV upload…");
        cvPath = await uploadRequiredFile("cv", cvFile);
      }

      const finalAnswers: Record<string, string | boolean | string[]> = { ...answers };
      for (const f of fields) {
        if (f.type !== "file") continue;
        if (typeof finalAnswers[f.id] === "string" && String(finalAnswers[f.id]).trim()) continue;
        const picked = attachmentFiles[f.id];
        if (picked) {
          setUploadProgress(`Preparing "${f.label}" upload…`);
          finalAnswers[f.id] = await uploadRequiredFile("attachment", picked, f.label);
        }
      }

      setUploadProgress("Submitting application…");

      const numericFormId = Number(form.id);
      const roleTitle = activeRoles.length > 0 ? selectedRole.trim() : form.title;

      await submitCareerApplyAuthed({
        formId: Number.isFinite(numericFormId) && numericFormId > 0 ? numericFormId : undefined,
        selectedRole: roleTitle || undefined,
        fullName: fullName.trim(),
        email: email.trim(),
        phone: phone.trim(),
        position: roleTitle || undefined,
        resumeMode,
        resumePath,
        resumeText: resumeMode === "text" ? resumeText.trim() : undefined,
        cvMode,
        cvPath,
        cvText: cvMode === "text" ? cvText.trim() : undefined,
        answers: finalAnswers,
        message: message.trim() || undefined,
        honeypot: honeypot || undefined,
      });

      if (user?.id) removeLocalCareerDraft(user.id, form.id);
      deleteCareerFormDraft(form.id).catch(() => undefined);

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
              <h2 className="text-2xl font-bold text-slate-900 font-poppins">
                Thank You for Applying to HZ IT Company!
              </h2>
              <p className="mt-3 text-sm text-slate-700 max-w-lg mx-auto leading-relaxed">
                Your job application for <strong>{selectedRole || form.title}</strong> has been successfully submitted.
              </p>
              <p className="mt-2 text-sm text-slate-600 max-w-lg mx-auto leading-relaxed">
                Our recruitment team will review your application and contact you if you are shortlisted for the next stage of the selection process. We appreciate your interest in becoming a part of HZ IT Company.
              </p>
              <div className="mt-4 rounded-2xl bg-slate-50 border border-slate-200 px-5 py-3 text-xs text-slate-600 max-w-md mx-auto space-y-1">
                <div className="font-semibold text-slate-800">Best Wishes! Team HZ IT Company</div>
                <div>
                  Website:{" "}
                  <a href="https://hzitcompany.com/" target="_blank" rel="noreferrer" className="text-blue-600 hover:underline">
                    https://hzitcompany.com/
                  </a>{" "}
                  • Email:{" "}
                  <a href="mailto:hzitcompany@gmail.com" className="text-blue-600 hover:underline">
                    hzitcompany@gmail.com
                  </a>
                </div>
              </div>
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
                  <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3">
                    <h1 className="text-2xl sm:text-3xl font-bold text-slate-900 font-poppins tracking-tight">
                      {form.title}
                    </h1>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={copyShareLink}
                        className="inline-flex items-center gap-1.5 rounded-xl border border-blue-200 bg-blue-50 px-3 py-1.5 text-xs font-semibold text-blue-700 hover:bg-blue-100"
                      >
                        {copiedLink ? <Check size={13} className="text-emerald-600" /> : <Copy size={13} />}
                        {copiedLink ? "Link Copied!" : "Share Form Link"}
                      </button>
                      <a
                        href={`https://wa.me/?text=${encodeURIComponent(
                          `Apply at HZ IT Company — ${form.title}: ${shareableFormUrl}`
                        )}`}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-700 hover:bg-emerald-100"
                        title="Share on WhatsApp"
                      >
                        <Share2 size={13} /> WhatsApp
                      </a>
                    </div>
                  </div>
                  {form.description ? (
                    <p className="mt-3 text-sm text-slate-600 leading-relaxed whitespace-pre-line">{form.description}</p>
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

                  <div className="mt-4 pt-4 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2 text-xs text-emerald-800">
                    <div className="flex items-center gap-2">
                      <ShieldCheck size={16} className="text-emerald-600 shrink-0" />
                      <span>Private &amp; secure submission — your Resume, CV, and contact info are only visible to HZ IT Company admins.</span>
                    </div>
                    {isAuthed ? (
                      <div className="inline-flex items-center gap-1.5 rounded-full bg-slate-100 px-3 py-1 text-[11px] font-medium text-slate-700">
                        {backupStatus === "offline" ? (
                          <>
                            <CloudOff size={12} className="text-amber-600" />
                            <span>Backed up locally (offline)</span>
                          </>
                        ) : backupStatus === "saving" ? (
                          <>
                            <Cloud size={12} className="text-blue-600 animate-pulse" />
                            <span>Auto-saving draft…</span>
                          </>
                        ) : backupStatus === "saved" ? (
                          <>
                            <Cloud size={12} className="text-emerald-600" />
                            <span>
                              Auto-backed up{lastBackupAt ? ` • ${new Date(lastBackupAt).toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" })}` : ""} (kept 7 days)
                            </span>
                          </>
                        ) : (
                          <>
                            <Cloud size={12} className="text-slate-500" />
                            <span>Auto-backup enabled (kept 7 days)</span>
                          </>
                        )}
                      </div>
                    ) : null}
                  </div>
                </div>
              </div>

              {(draftNotice || idleMovedNotice) ? (
                <div className="rounded-2xl border border-blue-200 bg-blue-50 px-5 py-3.5 text-xs sm:text-sm text-blue-900 flex flex-wrap items-center justify-between gap-3 shadow-sm">
                  <div className="flex items-start gap-2.5">
                    <Cloud size={17} className="text-blue-600 shrink-0 mt-0.5" />
                    <div>
                      <div className="font-semibold">
                        {idleMovedNotice
                          ? "5 minutes inactive — this draft is also saved in My Submissions (Not Filled Yet)."
                          : draftNotice?.kind === "resumed"
                            ? "Draft resumed from your saved backup!"
                            : "Auto-backup restored your previous answers."}
                      </div>
                      <div className="text-xs text-blue-700 mt-0.5">
                        Your progress stays safely backed up for 7 days so you can continue anytime from{" "}
                        <Link to="/submissions" className="underline font-semibold">
                          My Submissions
                        </Link>
                        .
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={handleClearDraft}
                    className="inline-flex items-center gap-1 rounded-xl border border-blue-200 bg-white px-3 py-1.5 text-xs font-semibold text-blue-800 hover:bg-blue-100"
                  >
                    <RotateCcw size={12} /> Start Fresh
                  </button>
                </div>
              ) : null}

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
                    name="selectedRole"
                    required
                    value={selectedRole}
                    onChange={(e) => {
                      const chosen = e.target.value;
                      setSelectedRole(chosen);
                      const matched = activeRoles.find((r) => r.title === chosen);
                      const matchedDept = matched?.department?.trim();
                      if (matchedDept) {
                        setAnswers((a) => ({ ...a, s2_department: matchedDept }));
                      }
                    }}
                    className="w-full rounded-xl border border-slate-300 bg-white px-4 py-3 text-sm font-medium text-slate-900 focus:border-blue-600 focus:ring-2 focus:ring-blue-600/15 outline-none"
                  >
                    <option value="">— Select a job role from dropdown —</option>
                    {Object.entries(displayedGroupedRoles).map(([dept, roles]) => (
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
                  {selectedDeptAnswer && groupedRoles[selectedDeptAnswer] && Object.keys(groupedRoles).length > 1 ? (
                    <div className="mt-2 flex items-center justify-between text-xs text-blue-700">
                      <span>Showing roles in: <strong>{selectedDeptAnswer}</strong></span>
                      <button
                        type="button"
                        onClick={() => setAnswers((a) => {
                          const next = { ...a };
                          delete next["s2_department"];
                          return next;
                        })}
                        className="font-semibold underline hover:text-blue-900"
                      >
                        Show all {Object.keys(groupedRoles).length} departments
                      </button>
                    </div>
                  ) : null}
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
                      name="fullName"
                      type="text"
                      autoComplete="name"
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
                      name="email"
                      type="email"
                      autoComplete="email"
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
                      name="phone"
                      type="tel"
                      autoComplete="tel"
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
                      <label htmlFor={resumeMode === "file" ? "resumeFile" : "resumeText"} className="text-sm font-bold text-slate-900">
                        Resume <span className="text-rose-500">*</span>
                      </label>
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
                      <label htmlFor="resumeFile" className="flex flex-col items-center justify-center min-h-[140px] rounded-xl border-2 border-dashed border-slate-300 bg-white hover:border-blue-400 cursor-pointer p-4 text-center transition-colors">
                        <input
                          id="resumeFile"
                          name="resumeFile"
                          type="file"
                          accept=".pdf,.doc,.docx,application/pdf,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
                          className="sr-only"
                          onChange={(e) => handleResumeFilePick(e.target.files?.[0] ?? null)}
                        />
                        {resumeFile || savedResumeName ? (
                          <>
                            <CheckCircle2 size={24} className="text-emerald-600 mb-1.5" />
                            <div className="text-xs font-semibold text-emerald-700 break-all">
                              {resumeFile?.name ?? savedResumeName}
                            </div>
                            <div className="text-[11px] text-slate-500 mt-0.5">
                              {resumeFile ? `${(resumeFile.size / 1024).toFixed(0)} KB` : "Restored from backup"} • Click to replace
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
                        id="resumeText"
                        name="resumeText"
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
                      <label htmlFor={cvMode === "file" ? "cvFile" : "cvText"} className="text-sm font-bold text-slate-900">
                        CV <span className="text-rose-500">*</span>
                      </label>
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
                      <label htmlFor="cvFile" className="flex flex-col items-center justify-center min-h-[140px] rounded-xl border-2 border-dashed border-slate-300 bg-white hover:border-indigo-400 cursor-pointer p-4 text-center transition-colors">
                        <input
                          id="cvFile"
                          name="cvFile"
                          type="file"
                          accept=".pdf,.doc,.docx,application/pdf,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
                          className="sr-only"
                          onChange={(e) => handleCvFilePick(e.target.files?.[0] ?? null)}
                        />
                        {cvFile || savedCvName ? (
                          <>
                            <CheckCircle2 size={24} className="text-emerald-600 mb-1.5" />
                            <div className="text-xs font-semibold text-emerald-700 break-all">
                              {cvFile?.name ?? savedCvName}
                            </div>
                            <div className="text-[11px] text-slate-500 mt-0.5">
                              {cvFile ? `${(cvFile.size / 1024).toFixed(0)} KB` : "Restored from backup"} • Click to replace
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
                        id="cvText"
                        name="cvText"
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
                  const inputId = `cf_${field.id}`;
                  const isGroupControl = field.type === "radio" || field.type === "checkboxes" || field.type === "scale";
                  const autoCompleteHint =
                    field.id === "s1_dob"
                      ? "bday"
                      : field.id === "s1_whatsapp"
                        ? "tel"
                        : field.id === "s1_city"
                          ? "address-level2"
                          : field.id === "s1_state"
                            ? "address-level1"
                            : field.id === "s1_address"
                              ? "street-address"
                              : field.type === "url"
                                ? "url"
                                : "off";

                  return (
                    <div key={field.id} className="rounded-2xl bg-white border border-slate-200 shadow-sm p-6">
                      {field.type !== "checkbox" ? (
                        isGroupControl ? (
                          <div id={`${inputId}_label`} className="block text-sm font-semibold text-slate-900 mb-2">
                            {field.label} {field.required ? <span className="text-rose-500">*</span> : null}
                          </div>
                        ) : (
                          <label htmlFor={inputId} className="block text-sm font-semibold text-slate-900 mb-2">
                            {field.label} {field.required ? <span className="text-rose-500">*</span> : null}
                          </label>
                        )
                      ) : null}

                      {field.type === "textarea" ? (
                        <textarea
                          id={inputId}
                          name={field.id}
                          rows={4}
                          required={field.required}
                          autoComplete={autoCompleteHint}
                          placeholder={field.placeholder || "Your answer"}
                          value={typeof val === "string" ? val : ""}
                          onChange={(e) => setAnswers((a) => ({ ...a, [field.id]: e.target.value }))}
                          className="w-full rounded-xl border border-slate-300 px-4 py-2.5 text-sm text-slate-900 focus:border-blue-600 focus:ring-2 focus:ring-blue-600/15 outline-none resize-y"
                        />
                      ) : field.type === "select" ? (
                        <select
                          id={inputId}
                          name={field.id}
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
                        <div className="space-y-2 pt-1" role="radiogroup" aria-labelledby={`${inputId}_label`}>
                          {(field.options ?? []).map((opt, optIdx) => {
                            const optId = `${inputId}_opt_${optIdx}`;
                            return (
                              <label
                                key={opt}
                                htmlFor={optId}
                                className={`flex items-center gap-3 rounded-xl border px-4 py-2.5 text-sm cursor-pointer transition-colors ${
                                  val === opt
                                    ? "border-blue-600 bg-blue-50 text-blue-900 font-medium"
                                    : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                                }`}
                              >
                                <input
                                  id={optId}
                                  type="radio"
                                  name={field.id}
                                  value={opt}
                                  checked={val === opt}
                                  onChange={() => setAnswers((a) => ({ ...a, [field.id]: opt }))}
                                />
                                <span>{opt}</span>
                              </label>
                            );
                          })}
                        </div>
                      ) : field.type === "checkboxes" ? (
                        <div className="space-y-2 pt-1" role="group" aria-labelledby={`${inputId}_label`}>
                          {(field.options ?? []).map((opt, optIdx) => {
                            const optId = `${inputId}_chk_${optIdx}`;
                            const checked = arrVal.includes(opt);
                            return (
                              <label
                                key={opt}
                                htmlFor={optId}
                                className={`flex items-center gap-3 rounded-xl border px-4 py-2.5 text-sm cursor-pointer transition-colors ${
                                  checked
                                    ? "border-blue-600 bg-blue-50 text-blue-900 font-medium"
                                    : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                                }`}
                              >
                                <input
                                  id={optId}
                                  name={`${field.id}[]`}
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
                        <div className="flex flex-wrap gap-2 pt-1" role="group" aria-labelledby={`${inputId}_label`}>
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
                        <label htmlFor={inputId} className="flex items-center gap-3 rounded-xl border border-slate-200 bg-slate-50/70 px-4 py-3 cursor-pointer w-full">
                          <input
                            id={inputId}
                            name={field.id}
                            type="checkbox"
                            checked={val === true}
                            onChange={(e) => setAnswers((a) => ({ ...a, [field.id]: e.target.checked }))}
                          />
                          <span className="text-sm font-medium text-slate-800">
                            {field.label} {field.required ? <span className="text-rose-500">*</span> : null}
                          </span>
                        </label>
                      ) : field.type === "file" ? (
                        <div className="space-y-2">
                          <label htmlFor={inputId} className="flex flex-col items-center justify-center min-h-[120px] rounded-xl border-2 border-dashed border-slate-300 bg-slate-50/70 hover:border-blue-400 cursor-pointer p-4 text-center transition-colors">
                            <input
                              id={inputId}
                              name={field.id}
                              type="file"
                              accept=".pdf,.doc,.docx,.png,.jpg,.jpeg,.webp"
                              className="sr-only"
                              onChange={(e) => handleAttachmentPick(field, e.target.files?.[0] ?? null)}
                            />
                            {attachmentFiles[field.id] || savedAttachmentMeta[field.id]?.fileName ? (
                              <>
                                <CheckCircle2 size={22} className="text-emerald-600 mb-1" />
                                <div className="text-xs font-semibold text-emerald-700 break-all">
                                  {attachmentFiles[field.id]?.name ?? savedAttachmentMeta[field.id]?.fileName}
                                </div>
                                <div className="text-[11px] text-slate-500 mt-0.5">
                                  {attachmentFiles[field.id]
                                    ? `${(attachmentFiles[field.id]!.size / 1024).toFixed(0)} KB`
                                    : "Restored from backup"}{" "}
                                  • Click to replace
                                </div>
                              </>
                            ) : (
                              <>
                                <Upload size={20} className="text-blue-600 mb-1" />
                                <div className="text-xs font-semibold text-slate-800">
                                  Upload File for {field.label}
                                </div>
                                <div className="text-[11px] text-slate-400 mt-0.5">
                                  PDF, DOC, DOCX, PNG, JPG or WEBP (max {MAX_MB}MB)
                                </div>
                              </>
                            )}
                          </label>
                          {attachmentFiles[field.id] || savedAttachmentMeta[field.id]?.fileName ? (
                            <button
                              type="button"
                              onClick={() => handleAttachmentPick(field, null)}
                              className="text-xs font-semibold text-rose-600 hover:underline"
                            >
                              Remove selected file
                            </button>
                          ) : null}
                        </div>
                      ) : (
                        <input
                          id={inputId}
                          name={field.id}
                          autoComplete={autoCompleteHint}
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
                  name="message"
                  rows={3}
                  autoComplete="off"
                  value={message}
                  onChange={(e) => setMessage(e.target.value)}
                  placeholder="Anything else you'd like our hiring team to know…"
                  className="w-full rounded-xl border border-slate-300 px-4 py-2.5 text-sm text-slate-900 focus:border-blue-600 outline-none resize-y"
                />
              </div>

              {submitError ? (
                <div className="rounded-2xl border border-rose-200 bg-rose-50 px-5 py-4 text-sm text-rose-800 flex items-center gap-2 shadow-sm">
                  <AlertCircle size={16} className="shrink-0" />
                  <span>{submitError}</span>
                </div>
              ) : null}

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
