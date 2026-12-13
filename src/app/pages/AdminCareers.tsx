import { useCallback, useEffect, useMemo, useState } from "react";
import { motion, AnimatePresence } from "motion/react";
import {
  Plus,
  Trash2,
  ArrowUp,
  ArrowDown,
  Eye,
  FileText,
  Download,
  CheckCircle2,
  Star,
  Sparkles,
  Megaphone,
  Layers,
  Users,
  Search,
  Copy,
  Check,
  X,
  Lock,
  Radio,
  ExternalLink,
} from "lucide-react";

import { Seo } from "../components/Seo";
import { useAuth } from "../auth/AuthProvider";
import { AdminShell } from "../components/admin/AdminShell";
import {
  createAdminCareerDownloadUrl,
  createAdminCareerForm,
  createAdminNotification,
  deleteAdminCareerForm,
  deleteAdminNotification,
  fetchAdminCareerForms,
  fetchAdminCareers,
  fetchAdminNotifications,
  publishShortlistNotification,
  updateAdminCareerForm,
  updateAdminCareerStatus,
  type AdminCareerFormFilters,
  type AdminNotificationItem,
  type CareerApplicationStatus,
  type CareerFieldType,
  type CareerForm,
  type CareerFormField,
  type UpsertCareerFormInput,
} from "../services/platformService";

const STATUS_OPTIONS: Array<{ label: string; value: CareerApplicationStatus | "all" }> = [
  { label: "All Statuses", value: "all" },
  { label: "New", value: "new" },
  { label: "Reviewing", value: "reviewing" },
  { label: "Shortlisted", value: "shortlisted" },
  { label: "Hired", value: "hired" },
  { label: "Rejected", value: "rejected" },
];

const FIELD_TYPES: Array<{ value: CareerFieldType; label: string }> = [
  { value: "text", label: "Short Text" },
  { value: "textarea", label: "Long Answer" },
  { value: "select", label: "Dropdown" },
  { value: "radio", label: "Multiple Choice" },
  { value: "checkbox", label: "Checkbox (Yes/No)" },
  { value: "number", label: "Number" },
  { value: "url", label: "Link / URL" },
  { value: "date", label: "Date" },
];

function statusBadgeClass(status: string) {
  switch (status) {
    case "shortlisted":
      return "bg-emerald-50 text-emerald-700 border-emerald-200";
    case "reviewing":
      return "bg-amber-50 text-amber-700 border-amber-200";
    case "hired":
      return "bg-blue-50 text-blue-700 border-blue-200";
    case "rejected":
      return "bg-rose-50 text-rose-700 border-rose-200";
    default:
      return "bg-slate-100 text-slate-700 border-slate-200";
  }
}

function makeEmptyFormDraft(): UpsertCareerFormInput {
  return {
    title: "",
    department: "",
    employmentType: "Full-time",
    location: "India / Remote",
    description: "",
    isLive: true,
    deadline: "",
    fields: [],
  };
}

function toDatetimeLocal(iso?: string | null) {
  if (!iso) return "";
  const d = new Date(iso);
  if (!Number.isFinite(d.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function AdminCareers() {
  const { isAuthed, role } = useAuth();

  const [activeTab, setActiveTab] = useState<"builder" | "applications" | "notifications">("builder");
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  // Part 1: Forms state
  const [forms, setForms] = useState<CareerForm[]>([]);
  const [formsLoading, setFormsLoading] = useState(false);
  const [editingFormId, setEditingFormId] = useState<number | null>(null);
  const [draft, setDraft] = useState<UpsertCareerFormInput>(makeEmptyFormDraft);
  const [savingForm, setSavingForm] = useState(false);
  const [showPreview, setShowPreview] = useState(false);
  const [copiedFormId, setCopiedFormId] = useState<number | null>(null);

  // Part 2: Applications & Shortlist state
  const [apps, setApps] = useState<any[]>([]);
  const [appsLoading, setAppsLoading] = useState(false);
  const [formFilters, setFormFilters] = useState<AdminCareerFormFilters>({ forms: [], legacyPositions: [] });
  const [selectedFormFilter, setSelectedFormFilter] = useState<string>("all");
  const [q, setQ] = useState("");
  const [statusFilter, setStatusFilter] = useState<CareerApplicationStatus | "all">("all");
  const [detailRow, setDetailRow] = useState<any | null>(null);

  // Publish shortlist modal
  const [publishModalOpen, setPublishModalOpen] = useState(false);
  const [publishIncludeNames, setPublishIncludeNames] = useState(false);
  const [publishCustomMessage, setPublishCustomMessage] = useState("");
  const [publishingShortlist, setPublishingShortlist] = useState(false);

  // Notifications manager state
  const [adminNotifications, setAdminNotifications] = useState<AdminNotificationItem[]>([]);
  const [notifTitle, setNotifTitle] = useState("");
  const [notifMessage, setNotifMessage] = useState("");
  const [postingNotif, setPostingNotif] = useState(false);

  const showSuccess = useCallback((msg: string) => {
    setToast(msg);
    window.setTimeout(() => setToast((curr) => (curr === msg ? null : curr)), 4000);
  }, []);

  const loadForms = useCallback(async () => {
    setFormsLoading(true);
    try {
      const res = await fetchAdminCareerForms();
      setForms(res.items ?? []);
    } catch (e: any) {
      setError(e?.message ?? "Failed to load career forms");
    } finally {
      setFormsLoading(false);
    }
  }, []);

  const loadApplications = useCallback(async () => {
    setAppsLoading(true);
    try {
      const res = await fetchAdminCareers({
        q: q.trim() || undefined,
        status: statusFilter === "all" ? undefined : statusFilter,
        formId: selectedFormFilter === "all" ? undefined : selectedFormFilter,
        limit: 300,
      });
      setApps(res.items ?? []);
      if (res.formFilters) setFormFilters(res.formFilters);
    } catch (e: any) {
      setError(e?.message ?? "Failed to load applications");
    } finally {
      setAppsLoading(false);
    }
  }, [q, statusFilter, selectedFormFilter]);

  const loadNotifications = useCallback(async () => {
    try {
      const res = await fetchAdminNotifications();
      setAdminNotifications(res.items ?? []);
    } catch {
      // non-fatal
    }
  }, []);

  useEffect(() => {
    if (!isAuthed || role !== "admin") return;
    loadForms();
    loadNotifications();
  }, [isAuthed, role, loadForms, loadNotifications]);

  useEffect(() => {
    if (!isAuthed || role !== "admin") return;
    loadApplications();
  }, [isAuthed, role, loadApplications]);

  // Derived KPIs
  const kpis = useMemo(() => {
    const liveForms = forms.filter((f) => f.is_live).length;
    const totalFromForms = formFilters.forms.reduce((acc, f) => acc + f.total_count, 0) +
      formFilters.legacyPositions.reduce((acc, p) => acc + p.total_count, 0);
    const shortlistedTotal = formFilters.forms.reduce((acc, f) => acc + f.shortlisted_count, 0) +
      formFilters.legacyPositions.reduce((acc, p) => acc + p.shortlisted_count, 0);
    const pendingNew = apps.filter((a) => a.status === "new").length;
    return { liveForms, totalForms: forms.length, totalFromForms, shortlistedTotal, pendingNew };
  }, [forms, formFilters, apps]);

  const selectedFormObj = useMemo(() => {
    if (selectedFormFilter === "all" || selectedFormFilter.startsWith("legacy:")) return null;
    const id = Number(selectedFormFilter);
    return formFilters.forms.find((f) => f.id === id) ?? null;
  }, [selectedFormFilter, formFilters.forms]);

  // Part 1 Handlers
  function startNewForm() {
    setEditingFormId(null);
    setDraft(makeEmptyFormDraft());
    setError(null);
  }

  function startEditForm(form: CareerForm) {
    setEditingFormId(form.id);
    setDraft({
      title: form.title,
      department: form.department ?? "",
      employmentType: form.employment_type ?? "Full-time",
      location: form.location ?? "",
      description: form.description ?? "",
      isLive: form.is_live,
      deadline: toDatetimeLocal(form.deadline),
      fields: Array.isArray(form.fields) ? form.fields : [],
    });
    setActiveTab("builder");
    setError(null);
  }

  function duplicateForm(form: CareerForm) {
    setEditingFormId(null);
    setDraft({
      title: `${form.title} (Copy)`,
      department: form.department ?? "",
      employmentType: form.employment_type ?? "Full-time",
      location: form.location ?? "",
      description: form.description ?? "",
      isLive: false,
      deadline: "",
      fields: Array.isArray(form.fields) ? form.fields.map((f) => ({ ...f })) : [],
    });
    setActiveTab("builder");
  }

  function addCustomField() {
    const id = `field_${Date.now().toString(36)}`;
    const nextField: CareerFormField = {
      id,
      label: "New Question",
      type: "text",
      required: false,
      placeholder: "",
      options: [],
    };
    setDraft((prev) => ({ ...prev, fields: [...prev.fields, nextField] }));
  }

  function updateField(idx: number, patch: Partial<CareerFormField>) {
    setDraft((prev) => {
      const next = [...prev.fields];
      next[idx] = { ...next[idx], ...patch };
      return { ...prev, fields: next };
    });
  }

  function moveField(idx: number, dir: -1 | 1) {
    setDraft((prev) => {
      const target = idx + dir;
      if (target < 0 || target >= prev.fields.length) return prev;
      const next = [...prev.fields];
      const [item] = next.splice(idx, 1);
      next.splice(target, 0, item);
      return { ...prev, fields: next };
    });
  }

  function removeField(idx: number) {
    setDraft((prev) => ({
      ...prev,
      fields: prev.fields.filter((_, i) => i !== idx),
    }));
  }

  async function saveCareerForm(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (draft.title.trim().length < 2) {
      setError("Please enter a Form / Role Title (minimum 2 characters).");
      return;
    }

    const payload: UpsertCareerFormInput = {
      ...draft,
      title: draft.title.trim(),
      department: draft.department?.trim() || null,
      employmentType: draft.employmentType?.trim() || null,
      location: draft.location?.trim() || null,
      description: draft.description?.trim() || null,
      deadline: draft.deadline ? new Date(draft.deadline).toISOString() : null,
      fields: draft.fields.map((f) => ({
        ...f,
        label: f.label.trim() || "Question",
        options:
          f.type === "select" || f.type === "radio"
            ? (f.options ?? []).map((o) => o.trim()).filter(Boolean)
            : undefined,
      })),
    };

    setSavingForm(true);
    try {
      if (editingFormId) {
        await updateAdminCareerForm(editingFormId, payload);
        showSuccess(`Updated "${payload.title}" — Part 2 filter & live page synced.`);
      } else {
        const res = await createAdminCareerForm(payload);
        setEditingFormId(res.id);
        showSuccess(
          payload.isLive
            ? `Published "${payload.title}"! Added to Part 2 filters & Home Notifications.`
            : `Saved draft "${payload.title}".`
        );
      }
      await Promise.all([loadForms(), loadApplications(), loadNotifications()]);
    } catch (e: any) {
      setError(e?.message ?? "Failed to save career form");
    } finally {
      setSavingForm(false);
    }
  }

  async function toggleFormLive(form: CareerForm) {
    setError(null);
    try {
      await updateAdminCareerForm(form.id, {
        title: form.title,
        department: form.department,
        employmentType: form.employment_type,
        location: form.location,
        description: form.description,
        isLive: !form.is_live,
        deadline: form.deadline,
        fields: Array.isArray(form.fields) ? form.fields : [],
      });
      showSuccess(!form.is_live ? `"${form.title}" is now LIVE and notified!` : `"${form.title}" moved to Draft.`);
      await Promise.all([loadForms(), loadApplications(), loadNotifications()]);
    } catch (e: any) {
      setError(e?.message ?? "Failed to update live status");
    }
  }

  async function handleDeleteForm(form: CareerForm) {
    if (!window.confirm(`Delete form "${form.title}"? Existing applications will keep their records.`)) return;
    setError(null);
    try {
      await deleteAdminCareerForm(form.id);
      if (editingFormId === form.id) startNewForm();
      if (selectedFormFilter === String(form.id)) setSelectedFormFilter("all");
      showSuccess(`Deleted form "${form.title}".`);
      await Promise.all([loadForms(), loadApplications(), loadNotifications()]);
    } catch (e: any) {
      setError(e?.message ?? "Failed to delete form");
    }
  }

  function copyFormLink(formId: number) {
    const url = `${window.location.origin}/careers/apply/${formId}`;
    navigator.clipboard?.writeText(url).catch(() => undefined);
    setCopiedFormId(formId);
    setTimeout(() => setCopiedFormId((curr) => (curr === formId ? null : curr)), 2000);
  }

  // Part 2 Handlers
  async function downloadFile(id: number, kind: "resume" | "cv") {
    setError(null);
    try {
      const r = await createAdminCareerDownloadUrl(id, kind);
      window.open(r.url, "_blank", "noopener,noreferrer");
    } catch (e: any) {
      setError(e?.message ?? "Failed to create download link");
    }
  }

  async function setRowStatus(id: number, next: CareerApplicationStatus) {
    setError(null);
    try {
      await updateAdminCareerStatus(id, next);
      if (detailRow?.id === id) setDetailRow((r: any) => (r ? { ...r, status: next } : r));
      await Promise.all([loadApplications(), loadForms()]);
      showSuccess(next === "shortlisted" ? "Candidate shortlisted!" : `Status updated to ${next}.`);
    } catch (e: any) {
      setError(e?.message ?? "Failed to update status");
    }
  }

  async function handlePublishShortlist() {
    if (!selectedFormObj) return;
    setPublishingShortlist(true);
    setError(null);
    try {
      const res = await publishShortlistNotification(selectedFormObj.id, {
        includeNames: publishIncludeNames,
        customMessage: publishCustomMessage.trim() || undefined,
      });
      setPublishModalOpen(false);
      setPublishCustomMessage("");
      setPublishIncludeNames(false);
      showSuccess(`Shortlist notification published (${res.shortlistedCount} shortlisted for ${selectedFormObj.title}).`);
      await loadNotifications();
    } catch (e: any) {
      setError(e?.message ?? "Failed to publish shortlist notification");
    } finally {
      setPublishingShortlist(false);
    }
  }

  // Notifications Manager Handlers
  async function handlePostAnnouncement(e: React.FormEvent) {
    e.preventDefault();
    if (!notifTitle.trim() || !notifMessage.trim()) return;
    setPostingNotif(true);
    setError(null);
    try {
      await createAdminNotification({
        type: "announcement",
        title: notifTitle.trim(),
        message: notifMessage.trim(),
      });
      setNotifTitle("");
      setNotifMessage("");
      showSuccess("Announcement published to Home & Notifications page.");
      await loadNotifications();
    } catch (e: any) {
      setError(e?.message ?? "Failed to publish announcement");
    } finally {
      setPostingNotif(false);
    }
  }

  async function handleDeleteNotification(id: number) {
    setError(null);
    try {
      await deleteAdminNotification(id);
      await loadNotifications();
    } catch (e: any) {
      setError(e?.message ?? "Failed to delete notification");
    }
  }

  if (!isAuthed || role !== "admin") {
    return <div className="p-10 text-center">Access Denied</div>;
  }

  return (
    <AdminShell title="Careers Studio">
      <Seo title="Admin Careers Studio" description="Build custom career forms and shortlist applicants." path="/admin/careers" />

      {/* Top Hero / KPI Strip */}
      <motion.div
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        className="rounded-2xl border border-slate-200 bg-gradient-to-br from-slate-900 via-blue-950 to-blue-900 text-white p-6 shadow-sm mb-6"
      >
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-5">
          <div>
            <div className="inline-flex items-center gap-1.5 rounded-full bg-white/10 border border-white/15 px-3 py-1 text-xs font-medium text-blue-200 mb-2">
              <Sparkles size={13} /> Automated Form-to-Shortlist Pipeline
            </div>
            <h1 className="text-2xl md:text-3xl font-bold font-poppins tracking-tight">Careers &amp; Hiring Control</h1>
            <p className="mt-1 text-sm text-blue-100/80 max-w-2xl">
              Part 1 builds custom application forms (with mandatory Resume &amp; CV). Part 2 automatically organizes &amp; shortlists every applicant by form.
            </p>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 shrink-0">
            <div className="rounded-xl bg-white/10 border border-white/15 px-4 py-3">
              <div className="text-xs text-blue-200">Live Forms</div>
              <div className="text-xl font-bold mt-0.5">
                {kpis.liveForms} <span className="text-xs font-normal text-blue-200/80">/ {kpis.totalForms}</span>
              </div>
            </div>
            <div className="rounded-xl bg-white/10 border border-white/15 px-4 py-3">
              <div className="text-xs text-blue-200">Applications</div>
              <div className="text-xl font-bold mt-0.5">{kpis.totalFromForms}</div>
            </div>
            <div className="rounded-xl bg-emerald-500/20 border border-emerald-400/30 px-4 py-3">
              <div className="text-xs text-emerald-200">Shortlisted</div>
              <div className="text-xl font-bold mt-0.5 text-emerald-300">{kpis.shortlistedTotal}</div>
            </div>
            <div className="rounded-xl bg-white/10 border border-white/15 px-4 py-3">
              <div className="text-xs text-blue-200">New / Pending</div>
              <div className="text-xl font-bold mt-0.5">{kpis.pendingNew}</div>
            </div>
          </div>
        </div>

        {/* Segmented Two-Part + Notifications Switcher */}
        <div className="mt-6 flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setActiveTab("builder")}
            className={`inline-flex items-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold transition-all ${
              activeTab === "builder"
                ? "bg-white text-blue-950 shadow-md"
                : "bg-white/10 text-white/90 hover:bg-white/20"
            }`}
          >
            <Layers size={16} />
            Part 1: Custom Form Builder
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("applications")}
            className={`inline-flex items-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold transition-all ${
              activeTab === "applications"
                ? "bg-white text-blue-950 shadow-md"
                : "bg-white/10 text-white/90 hover:bg-white/20"
            }`}
          >
            <Users size={16} />
            Part 2: Applications &amp; Shortlist
            <span className="rounded-full bg-blue-600/20 px-2 py-0.5 text-xs">
              {kpis.totalFromForms}
            </span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("notifications")}
            className={`inline-flex items-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold transition-all ${
              activeTab === "notifications"
                ? "bg-white text-blue-950 shadow-md"
                : "bg-white/10 text-white/90 hover:bg-white/20"
            }`}
          >
            <Megaphone size={16} />
            Notifications Feed
            <span className="rounded-full bg-blue-600/20 px-2 py-0.5 text-xs">
              {adminNotifications.length}
            </span>
          </button>
        </div>
      </motion.div>

      {/* Banners */}
      {toast ? (
        <div className="mb-4 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-medium text-emerald-800 flex items-center justify-between">
          <span className="flex items-center gap-2">
            <CheckCircle2 size={16} /> {toast}
          </span>
          <button type="button" onClick={() => setToast(null)} className="text-emerald-700 hover:text-emerald-900">
            <X size={16} />
          </button>
        </div>
      ) : null}

      {error ? (
        <div className="mb-4 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800 flex items-center justify-between">
          <span>{error}</span>
          <button type="button" onClick={() => setError(null)} className="text-rose-700 hover:text-rose-900">
            <X size={16} />
          </button>
        </div>
      ) : null}

      {/* ──────────────── PART 1: CUSTOM FORM BUILDER ──────────────── */}
      {activeTab === "builder" ? (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
          {/* Left: Existing Forms List */}
          <div className="xl:col-span-5 rounded-2xl border border-slate-200 bg-white shadow-sm p-5">
            <div className="flex items-center justify-between gap-3 pb-4 border-b border-slate-100">
              <div>
                <h2 className="text-lg font-bold text-slate-900 font-poppins">Your Career Forms</h2>
                <p className="text-xs text-slate-500">Live forms appear on /careers &amp; Home notifications.</p>
              </div>
              <button
                type="button"
                onClick={startNewForm}
                className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-blue-700 transition-colors"
              >
                <Plus size={14} /> New Form
              </button>
            </div>

            {formsLoading ? (
              <div className="py-8 text-center text-sm text-slate-500">Loading forms…</div>
            ) : forms.length === 0 ? (
              <div className="py-10 text-center">
                <FileText size={32} className="mx-auto text-slate-300 mb-2" />
                <div className="text-sm font-medium text-slate-700">No custom forms yet</div>
                <p className="text-xs text-slate-500 mt-1">Create your first job opening form on the right.</p>
              </div>
            ) : (
              <div className="mt-4 space-y-3">
                {forms.map((form) => {
                  const isEditingThis = editingFormId === form.id;
                  return (
                    <div
                      key={form.id}
                      className={`rounded-xl border p-4 transition-all ${
                        isEditingThis
                          ? "border-blue-500 bg-blue-50/40 ring-2 ring-blue-500/15"
                          : "border-slate-200 bg-white hover:border-slate-300"
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="font-semibold text-slate-900 truncate">{form.title}</span>
                            <span
                              className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold border ${
                                form.is_live
                                  ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                                  : "bg-slate-100 text-slate-600 border-slate-200"
                              }`}
                            >
                              <Radio size={10} />
                              {form.is_live ? "Live" : "Draft"}
                            </span>
                          </div>
                          <div className="mt-1 text-xs text-slate-500 flex flex-wrap gap-x-2 gap-y-0.5">
                            {form.department ? <span>{form.department}</span> : null}
                            {form.employment_type ? <span>• {form.employment_type}</span> : null}
                            <span>• {(form.fields ?? []).length} custom field(s)</span>
                          </div>
                        </div>

                        <button
                          type="button"
                          onClick={() => toggleFormLive(form)}
                          className={`shrink-0 rounded-lg px-2.5 py-1 text-xs font-semibold border transition-colors ${
                            form.is_live
                              ? "border-amber-200 bg-amber-50 text-amber-800 hover:bg-amber-100"
                              : "border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100"
                          }`}
                        >
                          {form.is_live ? "Pause" : "Go Live"}
                        </button>
                      </div>

                      <div className="mt-3 pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2 text-xs">
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedFormFilter(String(form.id));
                              setActiveTab("applications");
                            }}
                            className="inline-flex items-center gap-1 rounded-lg bg-slate-100 hover:bg-blue-50 hover:text-blue-700 px-2.5 py-1 font-medium text-slate-700 transition-colors"
                          >
                            <Users size={12} />
                            {form.total_applications ?? 0} applied • {form.shortlisted_count ?? 0} shortlisted
                          </button>
                        </div>

                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => copyFormLink(form.id)}
                            title="Copy direct application link"
                            className="rounded-lg border border-slate-200 p-1.5 text-slate-600 hover:bg-slate-50"
                          >
                            {copiedFormId === form.id ? <Check size={14} className="text-emerald-600" /> : <Copy size={14} />}
                          </button>
                          <button
                            type="button"
                            onClick={() => duplicateForm(form)}
                            title="Duplicate form"
                            className="rounded-lg border border-slate-200 px-2 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
                          >
                            Clone
                          </button>
                          <button
                            type="button"
                            onClick={() => startEditForm(form)}
                            className="rounded-lg border border-blue-200 bg-blue-50 px-2.5 py-1 text-xs font-semibold text-blue-700 hover:bg-blue-100"
                          >
                            Edit
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteForm(form)}
                            title="Delete form"
                            className="rounded-lg border border-rose-200 p-1.5 text-rose-600 hover:bg-rose-50"
                          >
                            <Trash2 size={14} />
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Right: Form Designer */}
          <div className="xl:col-span-7 rounded-2xl border border-slate-200 bg-white shadow-sm p-5 sm:p-6">
            <div className="flex items-center justify-between gap-3 pb-4 border-b border-slate-100">
              <div>
                <h2 className="text-lg font-bold text-slate-900 font-poppins">
                  {editingFormId ? "Edit Career Form" : "Create New Career Form"}
                </h2>
                <p className="text-xs text-slate-500">
                  Name, Email, Phone, Resume &amp; CV are automatically enforced on every form.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowPreview(true)}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                <Eye size={14} /> Preview
              </button>
            </div>

            <form onSubmit={saveCareerForm} className="mt-5 space-y-5">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="sm:col-span-2">
                  <label className="block text-xs font-semibold uppercase tracking-wider text-slate-600 mb-1.5">
                    Form / Position Name *
                  </label>
                  <input
                    type="text"
                    required
                    value={draft.title}
                    onChange={(e) => setDraft((d) => ({ ...d, title: e.target.value }))}
                    placeholder="e.g. Junior React Developer — 2026"
                    className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm text-slate-900 focus:border-blue-600 focus:ring-2 focus:ring-blue-600/15 outline-none"
                  />
                  <p className="mt-1 text-[11px] text-slate-500">
                    This exact form name automatically appears in Part 2&apos;s shortlist &amp; filter bar.
                  </p>
                </div>

                <div>
                  <label className="block text-xs font-semibold uppercase tracking-wider text-slate-600 mb-1.5">
                    Department
                  </label>
                  <input
                    type="text"
                    value={draft.department ?? ""}
                    onChange={(e) => setDraft((d) => ({ ...d, department: e.target.value }))}
                    placeholder="e.g. Engineering, Design, Marketing"
                    className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm text-slate-900 focus:border-blue-600 outline-none"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold uppercase tracking-wider text-slate-600 mb-1.5">
                    Employment Type
                  </label>
                  <select
                    value={draft.employmentType ?? "Full-time"}
                    onChange={(e) => setDraft((d) => ({ ...d, employmentType: e.target.value }))}
                    className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 focus:border-blue-600 outline-none"
                  >
                    <option value="Full-time">Full-time</option>
                    <option value="Internship">Internship</option>
                    <option value="Part-time">Part-time</option>
                    <option value="Contract">Contract</option>
                    <option value="Freelance">Freelance</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold uppercase tracking-wider text-slate-600 mb-1.5">
                    Location
                  </label>
                  <input
                    type="text"
                    value={draft.location ?? ""}
                    onChange={(e) => setDraft((d) => ({ ...d, location: e.target.value }))}
                    placeholder="e.g. Kolkata / Remote"
                    className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm text-slate-900 focus:border-blue-600 outline-none"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold uppercase tracking-wider text-slate-600 mb-1.5">
                    Application Deadline (Optional)
                  </label>
                  <input
                    type="datetime-local"
                    value={draft.deadline ?? ""}
                    onChange={(e) => setDraft((d) => ({ ...d, deadline: e.target.value }))}
                    className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm text-slate-900 focus:border-blue-600 outline-none"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label className="block text-xs font-semibold uppercase tracking-wider text-slate-600 mb-1.5">
                    Role Description / Instructions
                  </label>
                  <textarea
                    rows={3}
                    value={draft.description ?? ""}
                    onChange={(e) => setDraft((d) => ({ ...d, description: e.target.value }))}
                    placeholder="Share responsibilities, skills required, or notes for applicants…"
                    className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm text-slate-900 focus:border-blue-600 outline-none resize-y"
                  />
                </div>
              </div>

              {/* Mandatory Core Fields Locked Card */}
              <div className="rounded-xl border border-blue-200 bg-blue-50/70 p-4">
                <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-blue-900">
                  <Lock size={13} /> Mandatory Core Fields (Always Included)
                </div>
                <div className="mt-2.5 flex flex-wrap gap-2">
                  {[
                    "Full Name *",
                    "Email ID *",
                    "Phone Number *",
                    "Resume * (PDF/DOCX or Written)",
                    "CV * (Written Form or PDF/DOCX)",
                  ].map((label) => (
                    <span
                      key={label}
                      className="inline-flex items-center rounded-lg bg-white border border-blue-200 px-2.5 py-1 text-xs font-medium text-blue-900"
                    >
                      {label}
                    </span>
                  ))}
                </div>
              </div>

              {/* Custom Questions Section */}
              <div>
                <div className="flex items-center justify-between gap-3 mb-3">
                  <div>
                    <h3 className="text-sm font-bold text-slate-900">Custom Form Questions</h3>
                    <p className="text-xs text-slate-500">Add any extra fields specific to this opening.</p>
                  </div>
                  <button
                    type="button"
                    onClick={addCustomField}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-blue-200 bg-blue-50 px-3 py-2 text-xs font-semibold text-blue-700 hover:bg-blue-100"
                  >
                    <Plus size={14} /> Add Field
                  </button>
                </div>

                {draft.fields.length === 0 ? (
                  <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50 py-6 px-4 text-center text-xs text-slate-500">
                    No extra custom questions added yet. Click &ldquo;Add Field&rdquo; to add Portfolio URL, Skills, Experience, etc.
                  </div>
                ) : (
                  <div className="space-y-3">
                    {draft.fields.map((field, idx) => (
                      <div key={field.id} className="rounded-xl border border-slate-200 bg-slate-50/60 p-4 space-y-3">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-bold text-slate-500">Question #{idx + 1}</span>
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => moveField(idx, -1)}
                              disabled={idx === 0}
                              className="rounded-lg border border-slate-200 bg-white p-1.5 text-slate-600 disabled:opacity-40 hover:bg-slate-50"
                              title="Move up"
                            >
                              <ArrowUp size={13} />
                            </button>
                            <button
                              type="button"
                              onClick={() => moveField(idx, 1)}
                              disabled={idx === draft.fields.length - 1}
                              className="rounded-lg border border-slate-200 bg-white p-1.5 text-slate-600 disabled:opacity-40 hover:bg-slate-50"
                              title="Move down"
                            >
                              <ArrowDown size={13} />
                            </button>
                            <button
                              type="button"
                              onClick={() => removeField(idx)}
                              className="rounded-lg border border-rose-200 bg-white p-1.5 text-rose-600 hover:bg-rose-50"
                              title="Delete question"
                            >
                              <Trash2 size={13} />
                            </button>
                          </div>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
                          <div className="sm:col-span-6">
                            <label className="block text-[11px] font-semibold text-slate-600 mb-1">Label *</label>
                            <input
                              type="text"
                              value={field.label}
                              onChange={(e) => updateField(idx, { label: e.target.value })}
                              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm outline-none focus:border-blue-600"
                              placeholder="e.g. GitHub Profile URL"
                            />
                          </div>
                          <div className="sm:col-span-4">
                            <label className="block text-[11px] font-semibold text-slate-600 mb-1">Field Type</label>
                            <select
                              value={field.type}
                              onChange={(e) => updateField(idx, { type: e.target.value as CareerFieldType })}
                              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm outline-none focus:border-blue-600"
                            >
                              {FIELD_TYPES.map((t) => (
                                <option key={t.value} value={t.value}>
                                  {t.label}
                                </option>
                              ))}
                            </select>
                          </div>
                          <div className="sm:col-span-2 flex items-end">
                            <label className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 cursor-pointer w-full justify-center">
                              <input
                                type="checkbox"
                                checked={field.required}
                                onChange={(e) => updateField(idx, { required: e.target.checked })}
                              />
                              Required
                            </label>
                          </div>
                        </div>

                        {field.type === "select" || field.type === "radio" ? (
                          <div>
                            <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                              Options (comma separated)
                            </label>
                            <input
                              type="text"
                              value={(field.options ?? []).join(", ")}
                              onChange={(e) =>
                                updateField(idx, {
                                  options: e.target.value
                                    .split(",")
                                    .map((s) => s.trim())
                                    .filter(Boolean),
                                })
                              }
                              placeholder="e.g. 0-1 years, 1-3 years, 3+ years"
                              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm outline-none focus:border-blue-600"
                            />
                          </div>
                        ) : field.type !== "checkbox" ? (
                          <div>
                            <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                              Placeholder (optional)
                            </label>
                            <input
                              type="text"
                              value={field.placeholder ?? ""}
                              onChange={(e) => updateField(idx, { placeholder: e.target.value })}
                              placeholder="Hint text shown inside the input…"
                              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm outline-none focus:border-blue-600"
                            />
                          </div>
                        ) : null}
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Publish Toggle & Save */}
              <div className="pt-4 border-t border-slate-100 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
                <label className="inline-flex items-center gap-2.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={draft.isLive}
                    onChange={(e) => setDraft((d) => ({ ...d, isLive: e.target.checked }))}
                    className="h-4 w-4 rounded border-slate-300 text-blue-600 focus:ring-blue-600"
                  />
                  <span className="text-sm font-semibold text-slate-800">
                    Make Form Live immediately (visible on Careers &amp; Home Notifications)
                  </span>
                </label>

                <div className="flex items-center gap-2">
                  {editingFormId ? (
                    <button
                      type="button"
                      onClick={startNewForm}
                      className="rounded-xl border border-slate-200 px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50"
                    >
                      Cancel Edit
                    </button>
                  ) : null}
                  <button
                    type="submit"
                    disabled={savingForm}
                    className="rounded-xl bg-blue-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-60 shadow-sm"
                  >
                    {savingForm ? "Saving…" : editingFormId ? "Update Form" : draft.isLive ? "Create & Go Live" : "Save Draft"}
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      ) : null}

      {/* ──────────────── PART 2: APPLICATIONS & SHORTLISTING ──────────────── */}
      {activeTab === "applications" ? (
        <div className="space-y-5">
          {/* Automated Form Filter Strip */}
          <div className="rounded-2xl border border-slate-200 bg-white shadow-sm p-5">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 mb-3">
              <div>
                <h2 className="text-base font-bold text-slate-900 font-poppins">Filter &amp; Shortlist by Form</h2>
                <p className="text-xs text-slate-500">
                  Every custom form from Part 1 appears here automatically. Pick a form to see &amp; shortlist its applicants.
                </p>
              </div>
              {selectedFormObj && selectedFormObj.shortlisted_count > 0 ? (
                <button
                  type="button"
                  onClick={() => setPublishModalOpen(true)}
                  className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-4 py-2.5 text-xs font-semibold text-white hover:bg-emerald-700 shadow-sm"
                >
                  <Megaphone size={14} />
                  Publish Shortlist Notice ({selectedFormObj.shortlisted_count})
                </button>
              ) : null}
            </div>

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => setSelectedFormFilter("all")}
                className={`inline-flex items-center gap-2 rounded-xl px-3.5 py-2 text-xs font-semibold border transition-all ${
                  selectedFormFilter === "all"
                    ? "bg-blue-600 text-white border-blue-600 shadow-sm"
                    : "bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100"
                }`}
              >
                All Forms
                <span className={`rounded-full px-2 py-0.5 text-[11px] ${selectedFormFilter === "all" ? "bg-white/20 text-white" : "bg-white text-slate-600"}`}>
                  {kpis.totalFromForms}
                </span>
              </button>

              {formFilters.forms.map((f) => {
                const active = selectedFormFilter === String(f.id);
                return (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => setSelectedFormFilter(String(f.id))}
                    className={`inline-flex items-center gap-2 rounded-xl px-3.5 py-2 text-xs font-semibold border transition-all ${
                      active
                        ? "bg-blue-600 text-white border-blue-600 shadow-sm"
                        : "bg-white text-slate-800 border-slate-200 hover:border-blue-300 hover:bg-blue-50/40"
                    }`}
                  >
                    <span className={`h-2 w-2 rounded-full ${f.is_live ? "bg-emerald-400" : "bg-slate-300"}`} />
                    <span>{f.title}</span>
                    <span className={`rounded-full px-2 py-0.5 text-[11px] ${active ? "bg-white/20 text-white" : "bg-slate-100 text-slate-600"}`}>
                      {f.total_count}
                      {f.shortlisted_count > 0 ? ` • ★ ${f.shortlisted_count}` : ""}
                    </span>
                  </button>
                );
              })}

              {formFilters.legacyPositions.map((lp) => {
                const key = `legacy:${lp.position}`;
                const active = selectedFormFilter === key;
                return (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setSelectedFormFilter(key)}
                    className={`inline-flex items-center gap-2 rounded-xl px-3.5 py-2 text-xs font-semibold border transition-all ${
                      active
                        ? "bg-blue-600 text-white border-blue-600 shadow-sm"
                        : "bg-white text-slate-600 border-slate-200 hover:bg-slate-50"
                    }`}
                  >
                    <span>{lp.position} (Legacy)</span>
                    <span className={`rounded-full px-2 py-0.5 text-[11px] ${active ? "bg-white/20 text-white" : "bg-slate-100 text-slate-600"}`}>
                      {lp.total_count}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Search, Status Filter & Table */}
          <div className="rounded-2xl border border-slate-200 bg-white shadow-sm p-5">
            <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-3">
              <div className="flex flex-col sm:flex-row gap-3 sm:items-center flex-1">
                <div className="relative w-full sm:w-80">
                  <Search size={15} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
                  <input
                    className="w-full min-h-10 rounded-xl border border-slate-200 bg-white pl-9 pr-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none"
                    placeholder="Search name, email, phone, answers…"
                    value={q}
                    onChange={(e) => setQ(e.target.value)}
                  />
                </div>

                <select
                  className="min-h-10 rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
                  value={statusFilter}
                  onChange={(e) => setStatusFilter(e.target.value as any)}
                  aria-label="Filter by status"
                >
                  {STATUS_OPTIONS.map((s) => (
                    <option key={s.value} value={s.value}>
                      {s.label}
                    </option>
                  ))}
                </select>

                <button
                  type="button"
                  onClick={() => setStatusFilter((curr) => (curr === "shortlisted" ? "all" : "shortlisted"))}
                  className={`min-h-10 inline-flex items-center gap-1.5 rounded-xl border px-3.5 text-xs font-semibold transition-colors ${
                    statusFilter === "shortlisted"
                      ? "border-emerald-600 bg-emerald-600 text-white"
                      : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                  }`}
                >
                  <Star size={14} className={statusFilter === "shortlisted" ? "fill-white" : ""} />
                  Shortlisted Only
                </button>
              </div>

              {appsLoading ? <div className="text-xs font-medium text-slate-500">Refreshing…</div> : null}
            </div>

            <div className="mt-5 overflow-auto rounded-xl border border-slate-200">
              <table className="min-w-[1020px] w-full text-sm">
                <thead className="bg-slate-50 text-xs uppercase tracking-wider text-slate-500">
                  <tr>
                    <th className="text-left px-4 py-3">Applied</th>
                    <th className="text-left px-4 py-3">Candidate</th>
                    <th className="text-left px-4 py-3">Form / Role</th>
                    <th className="text-left px-4 py-3">Status &amp; Shortlist</th>
                    <th className="text-left px-4 py-3">Resume &amp; CV</th>
                    <th className="text-left px-4 py-3">Details</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {apps.length === 0 ? (
                    <tr>
                      <td className="px-4 py-8 text-center text-slate-500" colSpan={6}>
                        No applications match this filter yet.
                      </td>
                    </tr>
                  ) : (
                    apps.map((r) => {
                      const isShortlisted = r.status === "shortlisted";
                      return (
                        <tr key={r.id} className={isShortlisted ? "bg-emerald-50/30" : "hover:bg-slate-50/60"}>
                          <td className="px-4 py-3 text-xs text-slate-500 whitespace-nowrap">
                            {r.created_at ? new Date(r.created_at).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" }) : "—"}
                          </td>
                          <td className="px-4 py-3">
                            <div className="font-semibold text-slate-900">{r.full_name}</div>
                            <div className="text-xs text-slate-600">
                              {r.email}
                              {r.phone ? ` • ${r.phone}` : ""}
                            </div>
                          </td>
                          <td className="px-4 py-3">
                            <span className="inline-flex items-center rounded-lg bg-blue-50 border border-blue-200 px-2.5 py-1 text-xs font-semibold text-blue-800">
                              {r.form_title || r.position}
                            </span>
                          </td>
                          <td className="px-4 py-3">
                            <div className="flex items-center gap-2">
                              <select
                                className={`min-h-9 rounded-lg border px-2.5 py-1 text-xs font-semibold outline-none ${statusBadgeClass(r.status)}`}
                                value={r.status}
                                onChange={(e) => setRowStatus(r.id, e.target.value as CareerApplicationStatus)}
                                aria-label="Update status"
                              >
                                {STATUS_OPTIONS.filter((s) => s.value !== "all").map((s) => (
                                  <option key={s.value} value={s.value} className="bg-white text-slate-900">
                                    {s.label}
                                  </option>
                                ))}
                              </select>
                              <button
                                type="button"
                                onClick={() => setRowStatus(r.id, isShortlisted ? "reviewing" : "shortlisted")}
                                title={isShortlisted ? "Remove from shortlist" : "Quick Shortlist"}
                                className={`min-h-9 inline-flex items-center gap-1 rounded-lg border px-2.5 text-xs font-semibold transition-colors ${
                                  isShortlisted
                                    ? "border-emerald-600 bg-emerald-600 text-white hover:bg-emerald-700"
                                    : "border-slate-200 bg-white text-slate-700 hover:border-emerald-400 hover:text-emerald-700"
                                }`}
                              >
                                <Star size={13} className={isShortlisted ? "fill-white" : ""} />
                                {isShortlisted ? "Shortlisted" : "Shortlist"}
                              </button>
                            </div>
                          </td>
                          <td className="px-4 py-3">
                            <div className="flex flex-wrap gap-1.5">
                              {r.resume_path ? (
                                <button
                                  type="button"
                                  onClick={() => downloadFile(r.id, "resume")}
                                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                                >
                                  <Download size={12} /> Resume
                                </button>
                              ) : r.resume_text ? (
                                <button
                                  type="button"
                                  onClick={() => setDetailRow(r)}
                                  className="inline-flex items-center gap-1 rounded-lg border border-blue-200 bg-blue-50 px-2.5 py-1.5 text-xs font-semibold text-blue-700 hover:bg-blue-100"
                                >
                                  <FileText size={12} /> Written Resume
                                </button>
                              ) : (
                                <span className="text-xs text-slate-400">No Resume</span>
                              )}

                              {r.cv_path ? (
                                <button
                                  type="button"
                                  onClick={() => downloadFile(r.id, "cv")}
                                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                                >
                                  <Download size={12} /> CV
                                </button>
                              ) : r.cv_text ? (
                                <button
                                  type="button"
                                  onClick={() => setDetailRow(r)}
                                  className="inline-flex items-center gap-1 rounded-lg border border-indigo-200 bg-indigo-50 px-2.5 py-1.5 text-xs font-semibold text-indigo-700 hover:bg-indigo-100"
                                >
                                  <FileText size={12} /> Written CV
                                </button>
                              ) : (
                                <span className="text-xs text-slate-400">No CV</span>
                              )}
                            </div>
                          </td>
                          <td className="px-4 py-3">
                            <button
                              type="button"
                              onClick={() => setDetailRow(r)}
                              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                            >
                              <Eye size={13} /> Inspect
                            </button>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      ) : null}

      {/* ──────────────── NOTIFICATIONS FEED MANAGER ──────────────── */}
      {activeTab === "notifications" ? (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <div className="lg:col-span-5 rounded-2xl border border-slate-200 bg-white shadow-sm p-5">
            <h2 className="text-lg font-bold text-slate-900 font-poppins">Post Company Update</h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Visible on the Home Notification Box and /notifications page. Never include private CVs or candidate contact details.
            </p>
            <form onSubmit={handlePostAnnouncement} className="mt-4 space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Title *</label>
                <input
                  type="text"
                  required
                  value={notifTitle}
                  onChange={(e) => setNotifTitle(e.target.value)}
                  placeholder="e.g. Walk-in Drive Update / Hiring Timeline"
                  className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm outline-none focus:border-blue-600"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Message *</label>
                <textarea
                  rows={4}
                  required
                  value={notifMessage}
                  onChange={(e) => setNotifMessage(e.target.value)}
                  placeholder="Write an announcement for visitors and applicants…"
                  className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm outline-none focus:border-blue-600 resize-y"
                />
              </div>
              <button
                type="submit"
                disabled={postingNotif}
                className="w-full rounded-xl bg-blue-600 py-2.5 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-60"
              >
                {postingNotif ? "Publishing…" : "Publish Notification"}
              </button>
            </form>
          </div>

          <div className="lg:col-span-7 rounded-2xl border border-slate-200 bg-white shadow-sm p-5">
            <div className="flex items-center justify-between gap-3 pb-3 border-b border-slate-100">
              <h2 className="text-lg font-bold text-slate-900 font-poppins">Published Notifications</h2>
              <a
                href="/notifications"
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 text-xs font-semibold text-blue-600 hover:underline"
              >
                Open Public Page <ExternalLink size={12} />
              </a>
            </div>
            <div className="mt-4 space-y-3">
              {adminNotifications.length === 0 ? (
                <div className="py-8 text-center text-sm text-slate-500">No notifications published yet.</div>
              ) : (
                adminNotifications.map((n) => (
                  <div key={n.id} className="rounded-xl border border-slate-200 p-4 flex items-start justify-between gap-3">
                    <div>
                      <div className="flex items-center gap-2 flex-wrap">
                        <span
                          className={`rounded-full px-2 py-0.5 text-[11px] font-semibold uppercase ${
                            n.type === "career_form"
                              ? "bg-blue-50 text-blue-700"
                              : n.type === "shortlist"
                                ? "bg-emerald-50 text-emerald-700"
                                : "bg-slate-100 text-slate-700"
                          }`}
                        >
                          {n.type.replace("_", " ")}
                        </span>
                        <span className="text-xs text-slate-400">
                          {new Date(n.created_at).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" })}
                        </span>
                      </div>
                      <div className="font-semibold text-slate-900 mt-1">{n.title}</div>
                      <p className="text-xs text-slate-600 mt-1 whitespace-pre-wrap">{n.message}</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleDeleteNotification(n.id)}
                      className="rounded-lg border border-rose-200 p-1.5 text-rose-600 hover:bg-rose-50 shrink-0"
                      title="Delete notification"
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      ) : null}

      {/* ──────────────── APPLICATION DETAILS MODAL ──────────────── */}
      <AnimatePresence>
        {detailRow ? (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 bg-black/40 backdrop-blur-xs flex items-center justify-center p-4"
            onClick={() => setDetailRow(null)}
          >
            <motion.div
              initial={{ scale: 0.96, y: 12 }}
              animate={{ scale: 1, y: 0 }}
              exit={{ scale: 0.96, y: 12 }}
              className="w-full max-w-2xl max-h-[88vh] overflow-y-auto rounded-2xl bg-white shadow-2xl border border-slate-200 p-6"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-start justify-between gap-3 pb-4 border-b border-slate-100">
                <div>
                  <span className="inline-flex items-center rounded-lg bg-blue-50 border border-blue-200 px-2.5 py-0.5 text-xs font-semibold text-blue-800">
                    {detailRow.form_title || detailRow.position}
                  </span>
                  <h3 className="text-xl font-bold text-slate-900 mt-2 font-poppins">{detailRow.full_name}</h3>
                  <p className="text-sm text-slate-600">
                    {detailRow.email} {detailRow.phone ? `• ${detailRow.phone}` : ""}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setDetailRow(null)}
                  className="rounded-xl border border-slate-200 p-2 text-slate-500 hover:bg-slate-50"
                >
                  <X size={16} />
                </button>
              </div>

              <div className="mt-4 space-y-5 text-sm">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-xs font-semibold text-slate-500 uppercase">Status:</span>
                  {(["new", "reviewing", "shortlisted", "hired", "rejected"] as CareerApplicationStatus[]).map((st) => (
                    <button
                      key={st}
                      type="button"
                      onClick={() => setRowStatus(detailRow.id, st)}
                      className={`rounded-lg border px-3 py-1 text-xs font-semibold capitalize transition-colors ${
                        detailRow.status === st
                          ? "border-blue-600 bg-blue-600 text-white"
                          : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                      }`}
                    >
                      {st}
                    </button>
                  ))}
                </div>

                {/* Resume & CV */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
                    <div className="text-xs font-bold uppercase text-slate-500 mb-2">Resume</div>
                    {detailRow.resume_path ? (
                      <button
                        type="button"
                        onClick={() => downloadFile(detailRow.id, "resume")}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3 py-2 text-xs font-semibold text-white hover:bg-blue-700"
                      >
                        <Download size={13} /> Download Resume File
                      </button>
                    ) : null}
                    {detailRow.resume_text ? (
                      <div className="mt-2 max-h-48 overflow-y-auto whitespace-pre-wrap text-xs text-slate-800 bg-white rounded-lg border border-slate-200 p-3">
                        {detailRow.resume_text}
                      </div>
                    ) : null}
                  </div>

                  <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
                    <div className="text-xs font-bold uppercase text-slate-500 mb-2">CV</div>
                    {detailRow.cv_path ? (
                      <button
                        type="button"
                        onClick={() => downloadFile(detailRow.id, "cv")}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-2 text-xs font-semibold text-white hover:bg-indigo-700"
                      >
                        <Download size={13} /> Download CV File
                      </button>
                    ) : null}
                    {detailRow.cv_text ? (
                      <div className="mt-2 max-h-48 overflow-y-auto whitespace-pre-wrap text-xs text-slate-800 bg-white rounded-lg border border-slate-200 p-3">
                        {detailRow.cv_text}
                      </div>
                    ) : null}
                  </div>
                </div>

                {/* Custom Form Answers */}
                {detailRow.answers && Object.keys(detailRow.answers).length > 0 ? (
                  <div>
                    <div className="text-xs font-bold uppercase text-slate-500 mb-2">Custom Form Answers</div>
                    <div className="divide-y divide-slate-100 rounded-xl border border-slate-200">
                      {Object.entries(detailRow.answers).map(([k, entry]: [string, any]) => (
                        <div key={k} className="p-3">
                          <div className="text-xs font-semibold text-slate-500">{entry?.label ?? k}</div>
                          <div className="mt-0.5 text-sm text-slate-900 whitespace-pre-wrap">
                            {typeof entry?.value === "boolean" ? (entry.value ? "Yes" : "No") : String(entry?.value ?? "—")}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                ) : null}

                {detailRow.message ? (
                  <div>
                    <div className="text-xs font-bold uppercase text-slate-500 mb-1">Candidate Note</div>
                    <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-slate-800 whitespace-pre-wrap">
                      {detailRow.message}
                    </div>
                  </div>
                ) : null}
              </div>
            </motion.div>
          </motion.div>
        ) : null}
      </AnimatePresence>

      {/* ──────────────── PUBLISH SHORTLIST MODAL ──────────────── */}
      <AnimatePresence>
        {publishModalOpen && selectedFormObj ? (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 bg-black/40 backdrop-blur-xs flex items-center justify-center p-4"
            onClick={() => setPublishModalOpen(false)}
          >
            <motion.div
              initial={{ scale: 0.96, y: 10 }}
              animate={{ scale: 1, y: 0 }}
              exit={{ scale: 0.96, y: 10 }}
              className="w-full max-w-lg rounded-2xl bg-white shadow-2xl border border-slate-200 p-6"
              onClick={(e) => e.stopPropagation()}
            >
              <h3 className="text-lg font-bold text-slate-900 font-poppins">
                Publish Shortlist Notification
              </h3>
              <p className="text-xs text-slate-600 mt-1">
                Form: <strong>{selectedFormObj.title}</strong> ({selectedFormObj.shortlisted_count} shortlisted).
                Emails, phone numbers, resumes, and CVs are NEVER exposed publicly.
              </p>

              <div className="mt-4 space-y-4">
                <label className="flex items-start gap-2.5 rounded-xl border border-slate-200 bg-slate-50 p-3 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={publishIncludeNames}
                    onChange={(e) => setPublishIncludeNames(e.target.checked)}
                    className="mt-0.5"
                  />
                  <span className="text-xs text-slate-700">
                    <strong>Include shortlisted candidate names</strong> (display names only — no email, phone, or CV files will be shown). Leave unchecked to publish count only and let users check their personal status after sign-in.
                  </span>
                </label>

                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">
                    Custom Message (optional)
                  </label>
                  <textarea
                    rows={3}
                    value={publishCustomMessage}
                    onChange={(e) => setPublishCustomMessage(e.target.value)}
                    placeholder="Leave blank for automatic shortlist announcement…"
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm outline-none focus:border-blue-600"
                  />
                </div>
              </div>

              <div className="mt-5 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setPublishModalOpen(false)}
                  className="rounded-xl border border-slate-200 px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handlePublishShortlist}
                  disabled={publishingShortlist}
                  className="rounded-xl bg-emerald-600 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-60"
                >
                  {publishingShortlist ? "Publishing…" : "Publish Now"}
                </button>
              </div>
            </motion.div>
          </motion.div>
        ) : null}
      </AnimatePresence>

      {/* ──────────────── LIVE FORM PREVIEW MODAL ──────────────── */}
      <AnimatePresence>
        {showPreview ? (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 bg-black/40 backdrop-blur-xs flex items-center justify-center p-4"
            onClick={() => setShowPreview(false)}
          >
            <motion.div
              initial={{ scale: 0.96, y: 10 }}
              animate={{ scale: 1, y: 0 }}
              exit={{ scale: 0.96, y: 10 }}
              className="w-full max-w-xl max-h-[85vh] overflow-y-auto rounded-2xl bg-white shadow-2xl border border-slate-200 p-6"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-start justify-between gap-2 pb-3 border-b border-slate-100">
                <div>
                  <div className="text-xs font-semibold text-blue-600 uppercase">Applicant Form Preview</div>
                  <h3 className="text-xl font-bold text-slate-900 font-poppins mt-0.5">
                    {draft.title || "Untitled Role"}
                  </h3>
                  <div className="text-xs text-slate-500 mt-0.5">
                    {[draft.department, draft.employmentType, draft.location].filter(Boolean).join(" • ")}
                  </div>
                </div>
                <button type="button" onClick={() => setShowPreview(false)} className="rounded-lg border p-1.5 text-slate-500">
                  <X size={16} />
                </button>
              </div>

              {draft.description ? <p className="mt-3 text-sm text-slate-600">{draft.description}</p> : null}

              <div className="mt-4 space-y-3 text-sm">
                <div className="rounded-xl bg-slate-50 border border-slate-200 p-3 space-y-2">
                  <div className="text-xs font-bold text-slate-600">Standard Mandatory Fields</div>
                  <div className="text-xs text-slate-700">• Full Name * &nbsp; • Email ID * &nbsp; • Phone *</div>
                  <div className="text-xs text-slate-700">• Resume * (PDF/DOCX Upload OR Written Text)</div>
                  <div className="text-xs text-slate-700">• CV * (Written Form OR PDF/DOCX Upload)</div>
                </div>

                {draft.fields.map((f) => (
                  <div key={f.id} className="rounded-xl border border-slate-200 p-3">
                    <div className="text-xs font-semibold text-slate-800">
                      {f.label} {f.required ? <span className="text-rose-500">*</span> : null}
                    </div>
                    <div className="text-[11px] text-slate-400 mt-0.5 uppercase">{f.type}</div>
                  </div>
                ))}
              </div>
            </motion.div>
          </motion.div>
        ) : null}
      </AnimatePresence>
    </AdminShell>
  );
}
