import { useCallback, useEffect, useMemo, useRef, useState } from "react";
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
  Heading,
  Briefcase,
  Minus,
  Link2,
  Share2,
  Upload,
} from "lucide-react";

import { Seo } from "../components/Seo";
import { useAuth } from "../auth/AuthProvider";
import { AdminShell } from "../components/admin/AdminShell";
import {
  GHARCARE_20_ROLES,
  OFFICIAL_2026_FORM_DESCRIPTION,
  OFFICIAL_2026_FORM_FIELDS,
  QUICK_QUESTION_PRESETS,
} from "../data/gharcareTemplate";
import {
  clearAdminLegacyCareers,
  createAdminCareerDownloadUrl,
  createAdminCareerForm,
  createAdminNotification,
  createAdminResumesDownloadUrlByPath,
  deleteAdminCareerApplication,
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
  type CareerFormRole,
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
  { value: "text", label: "Short Answer" },
  { value: "textarea", label: "Paragraph" },
  { value: "select", label: "Dropdown" },
  { value: "radio", label: "Multiple Choice" },
  { value: "checkboxes", label: "Checkboxes (Multi-select)" },
  { value: "checkbox", label: "Yes/No Agreement" },
  { value: "scale", label: "Linear Scale (1–5)" },
  { value: "number", label: "Number" },
  { value: "url", label: "Link / URL" },
  { value: "date", label: "Date" },
  { value: "file", label: "File Upload (PDF / Image)" },
  { value: "section", label: "Section Header" },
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

type DeptRoleItem = {
  id: string;
  title: string;
  vacancies: number;
  isActive: boolean;
};

type DeptGroup = {
  id: string;
  name: string;
  roles: DeptRoleItem[];
};

function groupRolesByDepartment(roles: CareerFormRole[]): DeptGroup[] {
  const map = new Map<string, DeptGroup>();
  for (const r of roles) {
    if (!r) continue;
    const deptName = r.department?.trim() || "General";
    let group = map.get(deptName);
    if (!group) {
      group = {
        id: `dept_${map.size + 1}_${Date.now().toString(36)}`,
        name: deptName,
        roles: [],
      };
      map.set(deptName, group);
    }
    group.roles.push({
      id: r.id || `role_${Date.now().toString(36)}_${group.roles.length}`,
      title: r.title ?? "",
      vacancies: Number.isFinite(r.vacancies) && r.vacancies >= 1 ? r.vacancies : 1,
      isActive: r.isActive ?? true,
    });
  }
  return Array.from(map.values());
}

function flattenDeptGroups(groups: DeptGroup[]): CareerFormRole[] {
  const out: CareerFormRole[] = [];
  for (const g of groups) {
    const deptName = g.name.trim() || "General";
    for (const r of g.roles) {
      if (!r.title.trim()) continue;
      out.push({
        id: r.id,
        title: r.title.trim(),
        department: deptName,
        vacancies: Math.max(1, Number(r.vacancies) || 1),
        isActive: r.isActive,
      });
    }
  }
  return out;
}

function makeStarterDeptGroups(): DeptGroup[] {
  const ts = Date.now().toString(36);
  return [
    {
      id: `dept_${ts}_1`,
      name: "Department 1",
      roles: [{ id: `role_${ts}_1`, title: "", vacancies: 1, isActive: true }],
    },
  ];
}

function makeEmptyFormDraft(): UpsertCareerFormInput {
  return {
    title: "",
    department: "",
    employmentType: "Full-time",
    location: "India / Hybrid & On-site",
    description: "",
    isLive: true,
    deadline: "",
    roles: [],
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
  const [editingFormSlug, setEditingFormSlug] = useState<string | null>(null);
  const [draft, setDraft] = useState<UpsertCareerFormInput>(makeEmptyFormDraft);
  const [deptGroups, setDeptGroups] = useState<DeptGroup[]>(makeStarterDeptGroups);
  const [focusedFieldId, setFocusedFieldId] = useState<string | null>(null);
  const [savingForm, setSavingForm] = useState(false);
  const [showPreview, setShowPreview] = useState(false);
  const [copiedFormId, setCopiedFormId] = useState<number | null>(null);
  const [copiedBuilderLink, setCopiedBuilderLink] = useState(false);
  const [builderHighlight, setBuilderHighlight] = useState(false);

  const builderFormRef = useRef<HTMLFormElement | null>(null);
  const titleInputRef = useRef<HTMLInputElement | null>(null);

  // Bulk role paste state
  const [showBulkRoleBox, setShowBulkRoleBox] = useState(false);
  const [bulkRoleText, setBulkRoleText] = useState("");

  // Part 2: Applications & Shortlist state
  const [apps, setApps] = useState<any[]>([]);
  const [appsLoading, setAppsLoading] = useState(false);
  const [formFilters, setFormFilters] = useState<AdminCareerFormFilters>({
    forms: [],
    legacyPositions: [],
    roleFilters: [],
  });
  const [selectedFormFilter, setSelectedFormFilter] = useState<string>("all");
  const [selectedRoleFilter, setSelectedRoleFilter] = useState<string>("all");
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
    window.setTimeout(() => setToast((curr) => (curr === msg ? null : curr)), 4500);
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
        role: selectedRoleFilter === "all" ? undefined : selectedRoleFilter,
        limit: 300,
      });
      setApps(res.items ?? []);
      if (res.formFilters) setFormFilters(res.formFilters);
    } catch (e: any) {
      setError(e?.message ?? "Failed to load applications");
    } finally {
      setAppsLoading(false);
    }
  }, [q, statusFilter, selectedFormFilter, selectedRoleFilter]);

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
    const totalFromForms =
      formFilters.forms.reduce((acc, f) => acc + f.total_count, 0) +
      formFilters.legacyPositions.reduce((acc, p) => acc + p.total_count, 0);
    const shortlistedTotal =
      formFilters.forms.reduce((acc, f) => acc + f.shortlisted_count, 0) +
      formFilters.legacyPositions.reduce((acc, p) => acc + p.shortlisted_count, 0);
    const pendingNew = apps.filter((a) => a.status === "new").length;
    return { liveForms, totalForms: forms.length, totalFromForms, shortlistedTotal, pendingNew };
  }, [forms, formFilters, apps]);

  const selectedFormObj = useMemo(() => {
    if (selectedFormFilter === "all" || selectedFormFilter.startsWith("legacy:")) return null;
    const id = Number(selectedFormFilter);
    return formFilters.forms.find((f) => f.id === id) ?? null;
  }, [selectedFormFilter, formFilters.forms]);

  function focusBuilderTop(notice?: string) {
    setBuilderHighlight(true);
    window.setTimeout(() => setBuilderHighlight(false), 1200);
    window.requestAnimationFrame(() => {
      builderFormRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
      titleInputRef.current?.focus();
    });
    if (notice) showSuccess(notice);
  }

  // Part 1 Handlers
  function startNewForm() {
    setEditingFormId(null);
    setEditingFormSlug(null);
    setDraft(makeEmptyFormDraft());
    setDeptGroups(makeStarterDeptGroups());
    setFocusedFieldId(null);
    setActiveTab("builder");
    setError(null);
    focusBuilderTop("Blank form ready — enter Form Title, Departments & Roles below.");
  }

  function startGharCareTemplate() {
    setEditingFormId(null);
    setEditingFormSlug(null);
    const clonedRoles = GHARCARE_20_ROLES.map((r) => ({ ...r }));
    const clonedFields = OFFICIAL_2026_FORM_FIELDS.map((f) => ({
      ...f,
      options: f.options ? [...f.options] : undefined,
    }));
    setDraft({
      title: "HZ IT Company — Job Application Form (2026–27)",
      department: "All 4 Departments (20 Openings)",
      employmentType: "Full-time",
      location: "India / Work From Office, Remote & Hybrid",
      description: OFFICIAL_2026_FORM_DESCRIPTION,
      isLive: true,
      deadline: "",
      roles: clonedRoles,
      fields: clonedFields,
    });
    setDeptGroups(groupRolesByDepartment(clonedRoles));
    setActiveTab("builder");
    setError(null);
    focusBuilderTop("Loaded Official 8-Section 2026–27 Job Application Form with 20 Roles.");
  }

  function startEditForm(form: CareerForm) {
    setEditingFormId(form.id);
    setEditingFormSlug(form.slug ?? null);
    const loadedRoles = Array.isArray(form.roles) ? form.roles : [];
    setDraft({
      title: form.title,
      department: form.department ?? "",
      employmentType: form.employment_type ?? "Full-time",
      location: form.location ?? "",
      description: form.description ?? "",
      isLive: form.is_live,
      deadline: toDatetimeLocal(form.deadline),
      roles: loadedRoles,
      fields: Array.isArray(form.fields) ? form.fields : [],
    });
    setDeptGroups(groupRolesByDepartment(loadedRoles));
    setFocusedFieldId(null);
    setActiveTab("builder");
    setError(null);
    focusBuilderTop();
  }

  function duplicateForm(form: CareerForm) {
    setEditingFormId(null);
    setEditingFormSlug(null);
    const clonedRoles = Array.isArray(form.roles) ? form.roles.map((r) => ({ ...r })) : [];
    setDraft({
      title: `${form.title} (Copy)`,
      department: form.department ?? "",
      employmentType: form.employment_type ?? "Full-time",
      location: form.location ?? "",
      description: form.description ?? "",
      isLive: false,
      deadline: "",
      roles: clonedRoles,
      fields: Array.isArray(form.fields) ? form.fields.map((f) => ({ ...f })) : [],
    });
    setDeptGroups(groupRolesByDepartment(clonedRoles));
    setActiveTab("builder");
    focusBuilderTop(`Cloned "${form.title}" as a new draft.`);
  }

  // Keep draft.roles in sync whenever deptGroups changes
  function updateDepartments(updater: (prev: DeptGroup[]) => DeptGroup[]) {
    setDeptGroups((prev) => {
      const next = updater(prev);
      setDraft((d) => ({ ...d, roles: flattenDeptGroups(next) }));
      return next;
    });
  }

  function addDepartmentGroup() {
    const ts = Date.now().toString(36);
    updateDepartments((prev) => [
      ...prev,
      {
        id: `dept_${ts}_${prev.length + 1}`,
        name: `Department ${prev.length + 1}`,
        roles: [{ id: `role_${ts}_1`, title: "", vacancies: 1, isActive: true }],
      },
    ]);
  }

  function updateDepartmentName(deptIdx: number, name: string) {
    updateDepartments((prev) => {
      const next = [...prev];
      next[deptIdx] = { ...next[deptIdx], name };
      return next;
    });
  }

  function removeDepartmentGroup(deptIdx: number) {
    updateDepartments((prev) => prev.filter((_, i) => i !== deptIdx));
  }

  function addRoleInsideDepartment(deptIdx: number) {
    const ts = `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`;
    updateDepartments((prev) => {
      const next = [...prev];
      const target = next[deptIdx];
      if (!target) return prev;
      next[deptIdx] = {
        ...target,
        roles: [...target.roles, { id: `role_${ts}`, title: "", vacancies: 1, isActive: true }],
      };
      return next;
    });
  }

  function updateRoleInsideDepartment(deptIdx: number, roleIdx: number, patch: Partial<DeptRoleItem>) {
    updateDepartments((prev) => {
      const next = [...prev];
      const target = next[deptIdx];
      if (!target) return prev;
      const nextRoles = [...target.roles];
      nextRoles[roleIdx] = { ...nextRoles[roleIdx], ...patch };
      next[deptIdx] = { ...target, roles: nextRoles };
      return next;
    });
  }

  function removeRoleInsideDepartment(deptIdx: number, roleIdx: number) {
    updateDepartments((prev) => {
      const next = [...prev];
      const target = next[deptIdx];
      if (!target) return prev;
      next[deptIdx] = { ...target, roles: target.roles.filter((_, i) => i !== roleIdx) };
      return next;
    });
  }

  function handleBulkImportRoles() {
    const lines = bulkRoleText
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    if (!lines.length) return;
    const imported: CareerFormRole[] = lines.map((line, i) => {
      const parts = line.split("|").map((p) => p.trim());
      if (parts.length >= 2) {
        return {
          id: `role_${Date.now().toString(36)}_${i}`,
          department: parts[0],
          title: parts[1],
          vacancies: Number(parts[2]) > 0 ? Number(parts[2]) : 1,
          isActive: true,
        };
      }
      return {
        id: `role_${Date.now().toString(36)}_${i}`,
        department: draft.department || "Department 1",
        title: line,
        vacancies: 1,
        isActive: true,
      };
    });
    updateDepartments((prev) => {
      const combined = [...flattenDeptGroups(prev), ...imported];
      return groupRolesByDepartment(combined);
    });
    setBulkRoleText("");
    setShowBulkRoleBox(false);
    showSuccess(`Added ${imported.length} role(s) grouped by department.`);
  }

  // Google Forms Question Builders
  function addCustomField(type: CareerFieldType = "text", preset?: Omit<CareerFormField, "id">, customId?: string) {
    const id = customId ?? `q_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`;
    const nextField: CareerFormField = preset
      ? { id, ...preset }
      : {
          id,
          label: type === "section" ? "Section Title" : "Question",
          type,
          required: false,
          placeholder: "",
          options: type === "select" || type === "radio" || type === "checkboxes" ? ["Option 1", "Option 2"] : [],
        };
    setDraft((prev) => ({ ...prev, fields: [...prev.fields, nextField] }));
    setFocusedFieldId(id);
  }

  function isPresetActive(preset: (typeof QUICK_QUESTION_PRESETS)[number]): boolean {
    const targetLabel = preset.field.label.trim().toLowerCase();
    return draft.fields.some(
      (f) => f.id === preset.key || f.label.trim().toLowerCase() === targetLabel
    );
  }

  function togglePresetQuestion(preset: (typeof QUICK_QUESTION_PRESETS)[number]) {
    const targetLabel = preset.field.label.trim().toLowerCase();
    const exists = isPresetActive(preset);
    if (exists) {
      setDraft((prev) => ({
        ...prev,
        fields: prev.fields.filter(
          (f) => f.id !== preset.key && f.label.trim().toLowerCase() !== targetLabel
        ),
      }));
      if (focusedFieldId === preset.key) setFocusedFieldId(null);
    } else {
      addCustomField(preset.field.type, preset.field, preset.key);
    }
  }

  function duplicateField(idx: number) {
    setDraft((prev) => {
      const source = prev.fields[idx];
      if (!source) return prev;
      const copy: CareerFormField = {
        ...source,
        id: `q_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`,
        label: `${source.label} (Copy)`,
        options: source.options ? [...source.options] : undefined,
      };
      const next = [...prev.fields];
      next.splice(idx + 1, 0, copy);
      setFocusedFieldId(copy.id);
      return { ...prev, fields: next };
    });
  }

  function updateField(idx: number, patch: Partial<CareerFormField>) {
    setDraft((prev) => {
      const next = [...prev.fields];
      const updated = { ...next[idx], ...patch };
      if (
        (updated.type === "select" || updated.type === "radio" || updated.type === "checkboxes") &&
        (!updated.options || updated.options.length === 0)
      ) {
        updated.options = ["Option 1", "Option 2"];
      }
      next[idx] = updated;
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
      setError("Please enter a Form Title (minimum 2 characters).");
      return;
    }

    const cleanRoles = flattenDeptGroups(deptGroups);
    const activeDeptCount = deptGroups.filter((g) => g.roles.some((r) => r.title.trim())).length;
    const totalVacancies = cleanRoles.reduce((acc, r) => acc + (r.vacancies || 1), 0);
    const autoDeptSummary =
      draft.department?.trim() ||
      (activeDeptCount > 0 ? `${activeDeptCount} Department${activeDeptCount > 1 ? "s" : ""} (${totalVacancies} Openings)` : null);

    const payload: UpsertCareerFormInput = {
      ...draft,
      title: draft.title.trim(),
      department: autoDeptSummary,
      employmentType: draft.employmentType?.trim() || null,
      location: draft.location?.trim() || null,
      description: draft.description?.trim() || null,
      deadline: draft.deadline ? new Date(draft.deadline).toISOString() : null,
      roles: cleanRoles,
      fields: draft.fields.map((f) => ({
        ...f,
        label: f.label.trim() || "Question",
        options:
          f.type === "select" || f.type === "radio" || f.type === "checkboxes"
            ? (f.options ?? []).map((o) => o.trim()).filter(Boolean)
            : undefined,
      })),
    };

    setSavingForm(true);
    try {
      if (editingFormId) {
        const res = await updateAdminCareerForm(editingFormId, payload);
        setEditingFormSlug(res.form?.slug ?? editingFormSlug);
        showSuccess(`Published/Updated "${payload.title}" — Dropdown roles & Part 2 filters synced.`);
      } else {
        const res = await createAdminCareerForm(payload);
        setEditingFormId(res.id);
        setEditingFormSlug(res.form?.slug ?? null);
        showSuccess(
          payload.isLive
            ? `Published "${payload.title}"! Live on Careers & Home Notifications.`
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
        roles: Array.isArray(form.roles) ? form.roles : [],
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
      if (selectedFormFilter === String(form.id)) {
        setSelectedFormFilter("all");
        setSelectedRoleFilter("all");
      }
      showSuccess(`Deleted form "${form.title}".`);
      await Promise.all([loadForms(), loadApplications(), loadNotifications()]);
    } catch (e: any) {
      setError(e?.message ?? "Failed to delete form");
    }
  }

  function getFormShareUrl(idOrSlug: number | string) {
    return `${window.location.origin}/careers/apply/${idOrSlug}`;
  }

  function copyFormLink(formId: number, slug?: string | null) {
    const url = getFormShareUrl(slug || formId);
    navigator.clipboard?.writeText(url).catch(() => undefined);
    setCopiedFormId(formId);
    showSuccess(`Copied shareable link: ${url}`);
    setTimeout(() => setCopiedFormId((curr) => (curr === formId ? null : curr)), 2000);
  }

  function copyBuilderShareLink() {
    if (!editingFormId) return;
    const url = getFormShareUrl(editingFormSlug || editingFormId);
    navigator.clipboard?.writeText(url).catch(() => undefined);
    setCopiedBuilderLink(true);
    showSuccess(`Copied shareable link: ${url}`);
    setTimeout(() => setCopiedBuilderLink(false), 2000);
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

  async function downloadAttachmentByPath(path: string) {
    setError(null);
    try {
      const r = await createAdminResumesDownloadUrlByPath(path);
      window.open(r.url, "_blank", "noopener,noreferrer");
    } catch (e: any) {
      setError(e?.message ?? "Failed to download uploaded attachment");
    }
  }

  async function handleDeleteApplication(row: any) {
    if (!window.confirm(`Permanently remove application from "${row.full_name}"?`)) return;
    setError(null);
    try {
      await deleteAdminCareerApplication(row.id);
      if (detailRow?.id === row.id) setDetailRow(null);
      showSuccess(`Removed application from "${row.full_name}".`);
      await Promise.all([loadApplications(), loadForms()]);
    } catch (e: any) {
      setError(e?.message ?? "Failed to delete application");
    }
  }

  async function handleClearLegacy() {
    if (!window.confirm("Remove all legacy (pre-form-builder) applications from the database?")) return;
    setError(null);
    try {
      const res = await clearAdminLegacyCareers();
      setSelectedFormFilter("all");
      showSuccess(`Removed ${res.deletedCount} legacy application(s).`);
      await Promise.all([loadApplications(), loadForms()]);
    } catch (e: any) {
      setError(e?.message ?? "Failed to clear legacy applications");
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
        role: selectedRoleFilter !== "all" ? selectedRoleFilter : undefined,
      });
      setPublishModalOpen(false);
      setPublishCustomMessage("");
      setPublishIncludeNames(false);
      showSuccess(`Shortlist notification published (${res.shortlistedCount} shortlisted).`);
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

  const previewGroupedRoles = useMemo(() => {
    const groups: Record<string, CareerFormRole[]> = {};
    for (const r of draft.roles) {
      if (!r.isActive || !r.title.trim()) continue;
      const dept = r.department?.trim() || "Open Positions";
      if (!groups[dept]) groups[dept] = [];
      groups[dept].push(r);
    }
    return groups;
  }, [draft.roles]);

  if (!isAuthed || role !== "admin") {
    return <div className="p-10 text-center">Access Denied</div>;
  }

  return (
    <AdminShell title="Careers Studio">
      <Seo title="Admin Careers Studio" description="Google Forms style career builder & shortlisting." path="/admin/careers" />

      {/* Top Hero / KPI Strip */}
      <motion.div
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        className="rounded-2xl border border-slate-200 bg-gradient-to-br from-slate-900 via-blue-950 to-blue-900 text-white p-6 shadow-sm mb-6"
      >
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-5">
          <div>
            <div className="inline-flex items-center gap-1.5 rounded-full bg-white/10 border border-white/15 px-3 py-1 text-xs font-medium text-blue-200 mb-2">
              <Sparkles size={13} /> Google-Forms-Style Career Builder &amp; Automated Shortlist
            </div>
            <h1 className="text-2xl md:text-3xl font-bold font-poppins tracking-tight">Careers &amp; Hiring Control</h1>
            <p className="mt-1 text-sm text-blue-100/80 max-w-2xl">
              Part 1 lets you configure multi-role dropdowns and unlimited custom questions just like Google Forms. Part 2 automatically filters &amp; shortlists applicants by Form and Job Role.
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

        {/* Segmented Switcher */}
        <div className="mt-6 flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setActiveTab("builder")}
            className={`inline-flex items-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold transition-all ${
              activeTab === "builder" ? "bg-white text-blue-950 shadow-md" : "bg-white/10 text-white/90 hover:bg-white/20"
            }`}
          >
            <Layers size={16} />
            Part 1: Form Builder (Google Forms Style)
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
            <span className="rounded-full bg-blue-600/20 px-2 py-0.5 text-xs">{kpis.totalFromForms}</span>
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
            <span className="rounded-full bg-blue-600/20 px-2 py-0.5 text-xs">{adminNotifications.length}</span>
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

      {/* ──────────────── PART 1: GOOGLE FORMS STYLE BUILDER ──────────────── */}
      {activeTab === "builder" ? (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
          {/* Left Column: Forms Library */}
          <div className="xl:col-span-4 rounded-2xl border border-slate-200 bg-white shadow-sm p-5 space-y-4">
            <div className="flex items-center justify-between gap-2 pb-3 border-b border-slate-100">
              <div>
                <h2 className="text-base font-bold text-slate-900 font-poppins">Career Forms</h2>
                <p className="text-xs text-slate-500">Pick a form to edit or start fresh.</p>
              </div>
              <button
                type="button"
                onClick={startNewForm}
                className="inline-flex items-center gap-1 rounded-xl bg-blue-600 px-3 py-2 text-xs font-semibold text-white hover:bg-blue-700"
              >
                <Plus size={14} /> Blank
              </button>
            </div>

            <button
              type="button"
              onClick={startGharCareTemplate}
              className="w-full rounded-xl border border-indigo-200 bg-indigo-50/70 hover:bg-indigo-100 px-3.5 py-2.5 text-left transition-colors"
            >
              <div className="text-xs font-bold text-indigo-900 flex items-center gap-1.5">
                <Sparkles size={13} /> New from GharCare 20-Role Preset
              </div>
              <div className="text-[11px] text-indigo-700 mt-0.5">
                Pre-loads all 20 positions across 4 departments + starter questions
              </div>
            </button>

            {formsLoading ? (
              <div className="py-6 text-center text-sm text-slate-500">Loading forms…</div>
            ) : forms.length === 0 ? (
              <div className="py-8 text-center text-xs text-slate-500">
                No career forms saved yet. Create one using the builder on the right.
              </div>
            ) : (
              <div className="space-y-3">
                {forms.map((form) => {
                  const isEditingThis = editingFormId === form.id;
                  const roleCount = Array.isArray(form.roles) ? form.roles.filter((r) => r.isActive).length : 0;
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
                            <span className="font-semibold text-sm text-slate-900 truncate">{form.title}</span>
                            <span
                              className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold border ${
                                form.is_live
                                  ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                                  : "bg-slate-100 text-slate-600 border-slate-200"
                              }`}
                            >
                              <Radio size={9} />
                              {form.is_live ? "LIVE" : "DRAFT"}
                            </span>
                          </div>
                          <div className="mt-1 text-[11px] text-slate-500 flex flex-wrap gap-x-2">
                            <span>{roleCount > 0 ? `${roleCount} dropdown roles` : "Single role"}</span>
                            <span>• {(form.fields ?? []).length} questions</span>
                          </div>
                        </div>

                        <button
                          type="button"
                          onClick={() => toggleFormLive(form)}
                          className={`shrink-0 rounded-lg px-2.5 py-1 text-[11px] font-semibold border transition-colors ${
                            form.is_live
                              ? "border-amber-200 bg-amber-50 text-amber-800 hover:bg-amber-100"
                              : "border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100"
                          }`}
                        >
                          {form.is_live ? "Pause" : "Publish"}
                        </button>
                      </div>

                      <div className="mt-3 pt-2.5 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedFormFilter(String(form.id));
                            setSelectedRoleFilter("all");
                            setActiveTab("applications");
                          }}
                          className="inline-flex items-center gap-1 rounded-lg bg-slate-100 hover:bg-blue-50 hover:text-blue-700 px-2.5 py-1 text-[11px] font-semibold text-slate-700"
                        >
                          <Users size={11} />
                          {form.total_applications ?? 0} applied ({form.shortlisted_count ?? 0} ★)
                        </button>

                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => copyFormLink(form.id, form.slug)}
                            title="Copy shareable link"
                            className="rounded-lg border border-slate-200 p-1.5 text-slate-600 hover:bg-slate-50"
                          >
                            {copiedFormId === form.id ? <Check size={13} className="text-emerald-600" /> : <Copy size={13} />}
                          </button>
                          <button
                            type="button"
                            onClick={() => duplicateForm(form)}
                            className="rounded-lg border border-slate-200 px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50"
                          >
                            Clone
                          </button>
                          <button
                            type="button"
                            onClick={() => startEditForm(form)}
                            className="rounded-lg border border-blue-200 bg-blue-50 px-2.5 py-1 text-[11px] font-semibold text-blue-700 hover:bg-blue-100"
                          >
                            Edit
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteForm(form)}
                            className="rounded-lg border border-rose-200 p-1.5 text-rose-600 hover:bg-rose-50"
                          >
                            <Trash2 size={13} />
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Right Column: Google-Forms-style Canvas */}
          <div className="xl:col-span-8">
            <form ref={builderFormRef} onSubmit={saveCareerForm} className="space-y-4">
              {/* Top Action Bar (like Google Forms Publish bar) */}
              <div className="rounded-2xl border border-slate-200 bg-white px-5 py-3.5 shadow-sm flex flex-wrap items-center justify-between gap-3 sticky top-20 z-10">
                <div className="flex items-center gap-3">
                  <span className="text-sm font-bold text-slate-900">
                    {editingFormId ? "Editing Form" : "New Blank Form"}
                  </span>
                  <label className="inline-flex items-center gap-2 rounded-full bg-slate-100 px-3 py-1 text-xs font-semibold text-slate-800 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={draft.isLive}
                      onChange={(e) => setDraft((d) => ({ ...d, isLive: e.target.checked }))}
                    />
                    {draft.isLive ? "Live / Published" : "Draft"}
                  </label>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setShowPreview(true)}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    <Eye size={14} /> Preview Form
                  </button>
                  <button
                    type="submit"
                    disabled={savingForm}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-60 shadow-sm"
                  >
                    {savingForm ? "Saving…" : editingFormId ? "Save & Sync" : draft.isLive ? "Publish Form" : "Save Draft"}
                  </button>
                </div>
              </div>

              {/* Card 1: Google-Forms Header Card */}
              <div
                className={`rounded-2xl border bg-white shadow-sm overflow-hidden transition-all ${
                  builderHighlight ? "border-blue-500 ring-4 ring-blue-500/20" : "border-slate-200"
                }`}
              >
                <div className="h-2.5 bg-gradient-to-r from-blue-600 via-indigo-600 to-violet-600" />
                <div className="p-6 space-y-4">
                  <div>
                    <input
                      ref={titleInputRef}
                      type="text"
                      required
                      value={draft.title}
                      onChange={(e) => setDraft((d) => ({ ...d, title: e.target.value }))}
                      placeholder="Form Title (e.g. GharCare Project – Recruitment Positions)"
                      className="w-full text-2xl font-bold font-poppins text-slate-900 placeholder:text-slate-300 border-b border-slate-200 focus:border-blue-600 pb-2 outline-none"
                    />
                  </div>
                  <textarea
                    rows={2}
                    value={draft.description ?? ""}
                    onChange={(e) => setDraft((d) => ({ ...d, description: e.target.value }))}
                    placeholder="Form description or instructions for applicants…"
                    className="w-full text-sm text-slate-700 placeholder:text-slate-400 border-b border-slate-100 focus:border-blue-600 pb-2 outline-none resize-y"
                  />

                  <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 pt-1">
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-500 mb-1">Department Summary</label>
                      <input
                        type="text"
                        value={draft.department ?? ""}
                        onChange={(e) => setDraft((d) => ({ ...d, department: e.target.value }))}
                        placeholder="e.g. 4 Departments"
                        className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs text-slate-900 outline-none focus:border-blue-600"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-500 mb-1">Employment Type</label>
                      <select
                        value={draft.employmentType ?? "Full-time"}
                        onChange={(e) => setDraft((d) => ({ ...d, employmentType: e.target.value }))}
                        className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 outline-none focus:border-blue-600"
                      >
                        <option value="Full-time">Full-time</option>
                        <option value="Internship">Internship</option>
                        <option value="Part-time">Part-time</option>
                        <option value="Contract">Contract</option>
                        <option value="Freelance">Freelance</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-500 mb-1">Location</label>
                      <input
                        type="text"
                        value={draft.location ?? ""}
                        onChange={(e) => setDraft((d) => ({ ...d, location: e.target.value }))}
                        placeholder="India / Remote"
                        className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs text-slate-900 outline-none focus:border-blue-600"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-500 mb-1">Deadline (Optional)</label>
                      <input
                        type="datetime-local"
                        value={draft.deadline ?? ""}
                        onChange={(e) => setDraft((d) => ({ ...d, deadline: e.target.value }))}
                        className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs text-slate-900 outline-none focus:border-blue-600"
                      />
                    </div>
                  </div>

                  {/* Shareable Form Link Box */}
                  <div className="rounded-xl border border-blue-100 bg-blue-50/60 p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="min-w-0 flex items-center gap-2.5">
                      <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-blue-600 text-white">
                        <Link2 size={15} />
                      </span>
                      <div className="min-w-0">
                        <div className="text-[11px] font-bold uppercase tracking-wider text-blue-900">
                          Shareable Candidate Form Link
                        </div>
                        {editingFormId ? (
                          <div className="text-xs text-blue-800 truncate font-mono">
                            {getFormShareUrl(editingFormSlug || editingFormId)}
                          </div>
                        ) : (
                          <div className="text-xs text-slate-600">
                            Click <strong>Publish Form</strong> or <strong>Save Draft</strong> above to generate a shareable candidate link.
                          </div>
                        )}
                      </div>
                    </div>

                    {editingFormId ? (
                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={copyBuilderShareLink}
                          className="inline-flex items-center gap-1.5 rounded-lg bg-white border border-blue-200 px-3 py-1.5 text-xs font-semibold text-blue-700 hover:bg-blue-50"
                        >
                          {copiedBuilderLink ? <Check size={13} className="text-emerald-600" /> : <Copy size={13} />}
                          {copiedBuilderLink ? "Copied!" : "Copy Link"}
                        </button>
                        <a
                          href={`/careers/apply/${editingFormSlug || editingFormId}`}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1.5 rounded-lg bg-white border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                        >
                          <ExternalLink size={13} /> Open
                        </a>
                        <a
                          href={`https://wa.me/?text=${encodeURIComponent(
                            `Apply now at HZ IT Company — ${draft.title || "Job Application"}: ${getFormShareUrl(
                              editingFormSlug || editingFormId
                            )}`
                          )}`}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700"
                        >
                          <Share2 size={13} /> WhatsApp
                        </a>
                      </div>
                    ) : null}
                  </div>
                </div>
              </div>

              {/* Card 2: Department-Grouped Job Roles Dropdown Manager */}
              <div className="rounded-2xl border border-slate-200 bg-white shadow-sm p-6 space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2">
                      <Briefcase size={16} className="text-blue-600" />
                      <h3 className="text-base font-bold text-slate-900 font-poppins">
                        Departments &amp; Job Roles ({deptGroups.length} Dept{deptGroups.length === 1 ? "" : "s"} •{" "}
                        {draft.roles.filter((r) => r.isActive && r.title.trim()).length} Active Roles)
                      </h3>
                    </div>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Add as many Departments as you want (Department 1, Department 2, …) and add Job Roles inside each department. Applicants pick from a grouped dropdown menu!
                    </p>
                  </div>

                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        const loaded = GHARCARE_20_ROLES.map((r) => ({ ...r }));
                        setDeptGroups(groupRolesByDepartment(loaded));
                        setDraft((d) => ({ ...d, roles: loaded }));
                      }}
                      className="rounded-xl border border-indigo-200 bg-indigo-50 px-3 py-1.5 text-xs font-semibold text-indigo-700 hover:bg-indigo-100"
                    >
                      Load GharCare 20 Roles
                    </button>
                    <button
                      type="button"
                      onClick={() => setShowBulkRoleBox((v) => !v)}
                      className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100"
                    >
                      Bulk Paste Roles
                    </button>
                    <button
                      type="button"
                      onClick={addDepartmentGroup}
                      className="inline-flex items-center gap-1 rounded-xl bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-700"
                    >
                      <Plus size={13} /> Add Department
                    </button>
                  </div>
                </div>

                {showBulkRoleBox ? (
                  <div className="rounded-xl border border-blue-200 bg-blue-50/50 p-4 space-y-2">
                    <div className="text-xs font-semibold text-blue-900">
                      Paste one role per line (format: <code className="bg-white px-1 rounded">Department | Role Title | Vacancies</code>)
                    </div>
                    <textarea
                      rows={4}
                      value={bulkRoleText}
                      onChange={(e) => setBulkRoleText(e.target.value)}
                      placeholder={"Technology & Development | Frontend Web Developer | 1\nMarketing & Growth | Social Media Manager | 2"}
                      className="w-full rounded-xl border border-slate-300 bg-white p-2.5 text-xs outline-none focus:border-blue-600"
                    />
                    <div className="flex justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => setShowBulkRoleBox(false)}
                        className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-600"
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        onClick={handleBulkImportRoles}
                        className="rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-700"
                      >
                        Add Roles
                      </button>
                    </div>
                  </div>
                ) : null}

                {deptGroups.length === 0 ? (
                  <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50 py-5 px-4 text-center text-xs text-slate-500">
                    No departments added (applicants will apply directly to the Form Title). Click <strong>+ Add Department</strong> to create Department 1 and add roles inside it.
                  </div>
                ) : (
                  <div className="space-y-3">
                    {deptGroups.map((dept, deptIdx) => {
                      const activeCount = dept.roles.filter((r) => r.isActive && r.title.trim()).length;
                      return (
                        <div key={dept.id} className="rounded-2xl border border-slate-200 bg-slate-50/70 p-4 space-y-3">
                          <div className="flex flex-col sm:flex-row sm:items-center gap-2 justify-between">
                            <div className="flex items-center gap-2 flex-1">
                              <span className="inline-flex items-center justify-center rounded-lg bg-blue-600 text-white text-[11px] font-bold px-2.5 py-1 shrink-0">
                                Dept {deptIdx + 1}
                              </span>
                              <input
                                type="text"
                                value={dept.name}
                                onChange={(e) => updateDepartmentName(deptIdx, e.target.value)}
                                placeholder={`Department ${deptIdx + 1} Name (e.g. Technology & Development)`}
                                className="flex-1 rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm font-bold text-slate-900 outline-none focus:border-blue-600"
                              />
                              <span className="text-[11px] font-semibold text-slate-500 shrink-0 hidden sm:inline">
                                {activeCount} role{activeCount === 1 ? "" : "s"}
                              </span>
                            </div>

                            <div className="flex items-center gap-1.5 shrink-0">
                              <button
                                type="button"
                                onClick={() => addRoleInsideDepartment(deptIdx)}
                                className="inline-flex items-center gap-1 rounded-xl border border-blue-200 bg-blue-50 px-3 py-1.5 text-xs font-semibold text-blue-700 hover:bg-blue-100"
                              >
                                <Plus size={13} /> Add Role
                              </button>
                              <button
                                type="button"
                                onClick={() => removeDepartmentGroup(deptIdx)}
                                className="rounded-xl border border-rose-200 bg-white p-1.5 text-rose-600 hover:bg-rose-50"
                                title="Delete this department"
                              >
                                <Trash2 size={13} />
                              </button>
                            </div>
                          </div>

                          <div className="space-y-2 pl-1 sm:pl-3">
                            {dept.roles.map((r, roleIdx) => (
                              <div
                                key={r.id}
                                className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center rounded-xl border border-slate-200 bg-white p-2.5"
                              >
                                <div className="sm:col-span-8">
                                  <input
                                    type="text"
                                    value={r.title}
                                    onChange={(e) =>
                                      updateRoleInsideDepartment(deptIdx, roleIdx, { title: e.target.value })
                                    }
                                    placeholder={`Role ${roleIdx + 1} Title (e.g. Frontend Developer)`}
                                    className="w-full rounded-lg border border-slate-200 bg-slate-50/50 focus:bg-white px-2.5 py-1.5 text-xs font-medium text-slate-900 outline-none focus:border-blue-600"
                                  />
                                </div>
                                <div className="sm:col-span-2">
                                  <div className="flex items-center gap-1">
                                    <span className="text-[10px] text-slate-400">Qty</span>
                                    <input
                                      type="number"
                                      min={1}
                                      max={999}
                                      value={r.vacancies ?? 1}
                                      onChange={(e) =>
                                        updateRoleInsideDepartment(deptIdx, roleIdx, {
                                          vacancies: Math.max(1, Number(e.target.value) || 1),
                                        })
                                      }
                                      title="Vacancies"
                                      className="w-full rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-xs text-center outline-none focus:border-blue-600"
                                    />
                                  </div>
                                </div>
                                <div className="sm:col-span-2 flex items-center justify-end gap-2">
                                  <label className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-600 cursor-pointer">
                                    <input
                                      type="checkbox"
                                      checked={r.isActive}
                                      onChange={(e) =>
                                        updateRoleInsideDepartment(deptIdx, roleIdx, { isActive: e.target.checked })
                                      }
                                    />
                                    Live
                                  </label>
                                  <button
                                    type="button"
                                    onClick={() => removeRoleInsideDepartment(deptIdx, roleIdx)}
                                    className="rounded-lg border border-rose-200 bg-white p-1 text-rose-600 hover:bg-rose-50"
                                    title="Remove role"
                                  >
                                    <Trash2 size={12} />
                                  </button>
                                </div>
                              </div>
                            ))}
                          </div>
                        </div>
                      );
                    })}

                    <button
                      type="button"
                      onClick={addDepartmentGroup}
                      className="w-full rounded-xl border-2 border-dashed border-blue-200 bg-blue-50/40 hover:bg-blue-50 py-2.5 text-xs font-semibold text-blue-700 flex items-center justify-center gap-1.5 transition-colors"
                    >
                      <Plus size={14} /> Add Another Department (Department {deptGroups.length + 1})
                    </button>
                  </div>
                )}
              </div>

              {/* Card 3: Mandatory Core Fields Banner */}
              <div className="rounded-2xl border border-blue-200 bg-blue-50/70 p-4">
                <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-blue-900">
                  <Lock size={13} /> Mandatory Core Fields (Automatically Enforced on Every Form)
                </div>
                <div className="mt-2 flex flex-wrap gap-2">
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

              {/* Card 4+: Google-Forms-style Question Cards */}
              <div className="space-y-3">
                {draft.fields.map((field, idx) => {
                  const isFocused = focusedFieldId === field.id;
                  const needsOptions = field.type === "select" || field.type === "radio" || field.type === "checkboxes";

                  return (
                    <div
                      key={field.id}
                      onClick={() => setFocusedFieldId(field.id)}
                      className={`rounded-2xl border bg-white p-5 shadow-sm transition-all ${
                        isFocused
                          ? "border-blue-500 border-l-4 border-l-blue-600 shadow-md"
                          : "border-slate-200 hover:border-slate-300"
                      }`}
                    >
                      <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-start">
                        <div className="sm:col-span-7">
                          <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-1">
                            {field.type === "section" ? "Section Heading" : `Question #${idx + 1}`}
                          </label>
                          <input
                            type="text"
                            value={field.label}
                            onChange={(e) => updateField(idx, { label: e.target.value })}
                            placeholder={field.type === "section" ? "Section Title" : "Enter your question…"}
                            className="w-full rounded-xl bg-slate-50 border border-slate-200 px-3.5 py-2.5 text-sm font-semibold text-slate-900 focus:bg-white focus:border-blue-600 outline-none"
                          />
                        </div>
                        <div className="sm:col-span-5">
                          <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-1">
                            Answer Format (Type)
                          </label>
                          <select
                            value={field.type}
                            onChange={(e) => updateField(idx, { type: e.target.value as CareerFieldType })}
                            className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm font-medium text-slate-800 focus:border-blue-600 outline-none"
                          >
                            {FIELD_TYPES.map((t) => (
                              <option key={t.value} value={t.value}>
                                {t.label}
                              </option>
                            ))}
                          </select>
                        </div>
                      </div>

                      {/* Options Builder for Dropdown / Multiple Choice / Checkboxes */}
                      {needsOptions ? (
                        <div className="mt-4 space-y-2 pl-1">
                          {(field.options ?? []).map((opt, optIdx) => (
                            <div key={optIdx} className="flex items-center gap-2">
                              <span className="text-xs text-slate-400 w-5 text-center">
                                {field.type === "radio" ? "○" : field.type === "checkboxes" ? "☐" : `${optIdx + 1}.`}
                              </span>
                              <input
                                type="text"
                                value={opt}
                                onChange={(e) => {
                                  const nextOpts = [...(field.options ?? [])];
                                  nextOpts[optIdx] = e.target.value;
                                  updateField(idx, { options: nextOpts });
                                }}
                                className="flex-1 rounded-lg border border-slate-200 px-3 py-1.5 text-sm text-slate-800 focus:border-blue-600 outline-none"
                                placeholder={`Option ${optIdx + 1}`}
                              />
                              <button
                                type="button"
                                onClick={() => {
                                  const nextOpts = (field.options ?? []).filter((_, i) => i !== optIdx);
                                  updateField(idx, { options: nextOpts });
                                }}
                                className="rounded-lg p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50"
                                title="Remove option"
                              >
                                <X size={14} />
                              </button>
                            </div>
                          ))}
                          <button
                            type="button"
                            onClick={() =>
                              updateField(idx, {
                                options: [...(field.options ?? []), `Option ${(field.options ?? []).length + 1}`],
                              })
                            }
                            className="inline-flex items-center gap-1 text-xs font-semibold text-blue-600 hover:underline mt-1"
                          >
                            <Plus size={13} /> Add option
                          </button>
                        </div>
                      ) : field.type === "scale" ? (
                        <div className="mt-3 text-xs text-slate-500">
                          Applicants will pick a rating from <strong>1</strong> to <strong>5</strong>.
                        </div>
                      ) : field.type !== "checkbox" && field.type !== "section" ? (
                        <div className="mt-3 grid grid-cols-1 sm:grid-cols-2 gap-3">
                          <input
                            type="text"
                            value={field.placeholder ?? ""}
                            onChange={(e) => updateField(idx, { placeholder: e.target.value })}
                            placeholder="Placeholder / hint text (optional)"
                            className="w-full rounded-lg border border-slate-200 px-3 py-1.5 text-xs text-slate-700 outline-none focus:border-blue-600"
                          />
                          <input
                            type="text"
                            value={field.helpText ?? ""}
                            onChange={(e) => updateField(idx, { helpText: e.target.value })}
                            placeholder="Helper description below question (optional)"
                            className="w-full rounded-lg border border-slate-200 px-3 py-1.5 text-xs text-slate-700 outline-none focus:border-blue-600"
                          />
                        </div>
                      ) : field.type === "section" ? (
                        <div className="mt-3">
                          <input
                            type="text"
                            value={field.helpText ?? ""}
                            onChange={(e) => updateField(idx, { helpText: e.target.value })}
                            placeholder="Section description (optional)"
                            className="w-full rounded-lg border border-slate-200 px-3 py-1.5 text-xs text-slate-700 outline-none focus:border-blue-600"
                          />
                        </div>
                      ) : null}

                      {/* Card Footer Controls */}
                      <div className="mt-4 pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => moveField(idx, -1)}
                            disabled={idx === 0}
                            className="rounded-lg border border-slate-200 p-1.5 text-slate-600 disabled:opacity-40 hover:bg-slate-50"
                            title="Move up"
                          >
                            <ArrowUp size={13} />
                          </button>
                          <button
                            type="button"
                            onClick={() => moveField(idx, 1)}
                            disabled={idx === draft.fields.length - 1}
                            className="rounded-lg border border-slate-200 p-1.5 text-slate-600 disabled:opacity-40 hover:bg-slate-50"
                            title="Move down"
                          >
                            <ArrowDown size={13} />
                          </button>
                          <button
                            type="button"
                            onClick={() => duplicateField(idx)}
                            className="rounded-lg border border-slate-200 p-1.5 text-slate-600 hover:bg-slate-50"
                            title="Duplicate question"
                          >
                            <Copy size={13} />
                          </button>
                          <button
                            type="button"
                            onClick={() => removeField(idx)}
                            className="rounded-lg border border-rose-200 p-1.5 text-rose-600 hover:bg-rose-50"
                            title="Delete question"
                          >
                            <Trash2 size={13} />
                          </button>
                        </div>

                        {field.type !== "section" ? (
                          <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={field.required}
                              onChange={(e) => updateField(idx, { required: e.target.checked })}
                            />
                            Required
                          </label>
                        ) : null}
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Google-Forms-style Quick Add Toolbar + Toggleable Preset Chips */}
              <div className="rounded-2xl border border-dashed border-blue-300 bg-white p-5 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => addCustomField("text")}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-700 shadow-sm"
                    >
                      <Plus size={14} /> Add Question
                    </button>
                    <button
                      type="button"
                      onClick={() => addCustomField("section")}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100"
                    >
                      <Heading size={14} /> Add Section
                    </button>
                  </div>
                  <span className="text-[11px] text-slate-500">
                    Tip: Change any question&apos;s format (Dropdown, Multiple Choice, Checkboxes, etc.) inside its card above.
                  </span>
                </div>

                <div className="pt-3 border-t border-slate-100">
                  <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 mb-2">
                    One-Click Preset Questions (Click <span className="text-blue-600">+</span> to add, click highlighted <span className="text-rose-600">−</span> to remove)
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {QUICK_QUESTION_PRESETS.map((preset) => {
                      const active = isPresetActive(preset);
                      return (
                        <button
                          key={preset.key}
                          type="button"
                          onClick={() => togglePresetQuestion(preset)}
                          title={active ? `Remove "${preset.label}"` : `Add "${preset.label}"`}
                          className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold transition-all ${
                            active
                              ? "border-blue-600 bg-blue-600 text-white shadow-sm hover:bg-rose-600 hover:border-rose-600"
                              : "border-slate-200 bg-slate-50 text-slate-700 hover:bg-blue-50 hover:border-blue-300 hover:text-blue-700"
                          }`}
                        >
                          {active ? <Minus size={13} /> : <Plus size={13} />}
                          <span>{preset.label}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            </form>
          </div>
        </div>
      ) : null}

      {/* ──────────────── PART 2: APPLICATIONS & AUTOMATED FORM + ROLE SHORTLISTING ──────────────── */}
      {activeTab === "applications" ? (
        <div className="space-y-5">
          {/* Level 1: Automated Form Filter Bar */}
          <div className="rounded-2xl border border-slate-200 bg-white shadow-sm p-5 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
              <div>
                <h2 className="text-base font-bold text-slate-900 font-poppins">
                  Step 1: Filter by Form &amp; Step 2: Filter by Job Role
                </h2>
                <p className="text-xs text-slate-500">
                  Every form and its dropdown roles from Part 1 update here automatically for quick shortlisting.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {formFilters.legacyPositions.length > 0 ? (
                  <button
                    type="button"
                    onClick={handleClearLegacy}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-semibold text-rose-700 hover:bg-rose-100"
                  >
                    <Trash2 size={14} />
                    Clear Legacy ({formFilters.legacyPositions.reduce((a, p) => a + p.total_count, 0)})
                  </button>
                ) : null}
                {selectedFormObj ? (
                  <button
                    type="button"
                    onClick={() => setPublishModalOpen(true)}
                    className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-4 py-2.5 text-xs font-semibold text-white hover:bg-emerald-700 shadow-sm"
                  >
                    <Megaphone size={14} />
                    Publish Shortlist Notice
                  </button>
                ) : null}
              </div>
            </div>

            {/* Level 1: Forms */}
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => {
                  setSelectedFormFilter("all");
                  setSelectedRoleFilter("all");
                }}
                className={`inline-flex items-center gap-2 rounded-xl px-3.5 py-2 text-xs font-semibold border transition-all ${
                  selectedFormFilter === "all"
                    ? "bg-blue-600 text-white border-blue-600 shadow-sm"
                    : "bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100"
                }`}
              >
                All Forms
                <span
                  className={`rounded-full px-2 py-0.5 text-[11px] ${
                    selectedFormFilter === "all" ? "bg-white/20 text-white" : "bg-white text-slate-600"
                  }`}
                >
                  {kpis.totalFromForms}
                </span>
              </button>

              {formFilters.forms.map((f) => {
                const active = selectedFormFilter === String(f.id);
                return (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => {
                      setSelectedFormFilter(String(f.id));
                      setSelectedRoleFilter("all");
                    }}
                    className={`inline-flex items-center gap-2 rounded-xl px-3.5 py-2 text-xs font-semibold border transition-all ${
                      active
                        ? "bg-blue-600 text-white border-blue-600 shadow-sm"
                        : "bg-white text-slate-800 border-slate-200 hover:border-blue-300 hover:bg-blue-50/40"
                    }`}
                  >
                    <span className={`h-2 w-2 rounded-full ${f.is_live ? "bg-emerald-400" : "bg-slate-300"}`} />
                    <span>{f.title}</span>
                    <span
                      className={`rounded-full px-2 py-0.5 text-[11px] ${
                        active ? "bg-white/20 text-white" : "bg-slate-100 text-slate-600"
                      }`}
                    >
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
                    onClick={() => {
                      setSelectedFormFilter(key);
                      setSelectedRoleFilter("all");
                    }}
                    className={`inline-flex items-center gap-2 rounded-xl px-3.5 py-2 text-xs font-semibold border transition-all ${
                      active
                        ? "bg-blue-600 text-white border-blue-600 shadow-sm"
                        : "bg-white text-slate-600 border-slate-200 hover:bg-slate-50"
                    }`}
                  >
                    <span>{lp.position} (Legacy)</span>
                    <span
                      className={`rounded-full px-2 py-0.5 text-[11px] ${
                        active ? "bg-white/20 text-white" : "bg-slate-100 text-slate-600"
                      }`}
                    >
                      {lp.total_count}
                    </span>
                  </button>
                );
              })}
            </div>

            {/* Level 2: Automated Role Filter inside Selected Form */}
            {formFilters.roleFilters && formFilters.roleFilters.length > 0 ? (
              <div className="pt-3 border-t border-slate-100">
                <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-2">
                  Filter by Job Role in this Form ({formFilters.roleFilters.length} Roles)
                </div>
                <div className="flex flex-wrap gap-1.5 max-h-40 overflow-y-auto">
                  <button
                    type="button"
                    onClick={() => setSelectedRoleFilter("all")}
                    className={`rounded-lg px-3 py-1.5 text-xs font-semibold border transition-colors ${
                      selectedRoleFilter === "all"
                        ? "bg-indigo-600 text-white border-indigo-600"
                        : "bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100"
                    }`}
                  >
                    All Roles
                  </button>
                  {formFilters.roleFilters.map((rf) => {
                    const active = selectedRoleFilter.toLowerCase() === rf.title.toLowerCase();
                    return (
                      <button
                        key={rf.title}
                        type="button"
                        onClick={() => setSelectedRoleFilter(rf.title)}
                        className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium border transition-colors ${
                          active
                            ? "bg-indigo-600 text-white border-indigo-600"
                            : "bg-white text-slate-700 border-slate-200 hover:border-indigo-300"
                        }`}
                      >
                        <span>{rf.title}</span>
                        <span
                          className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold ${
                            active ? "bg-white/20 text-white" : "bg-slate-100 text-slate-600"
                          }`}
                        >
                          {rf.total_count}
                          {rf.shortlisted_count > 0 ? ` ★${rf.shortlisted_count}` : ""}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            ) : null}
          </div>

          {/* Search, Status Filter & Table */}
          <div className="rounded-2xl border border-slate-200 bg-white shadow-sm p-5">
            <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-3">
              <div className="flex flex-col sm:flex-row gap-3 sm:items-center flex-1">
                <div className="relative w-full sm:w-80">
                  <Search size={15} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
                  <input
                    className="w-full min-h-10 rounded-xl border border-slate-200 bg-white pl-9 pr-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none"
                    placeholder="Search name, email, phone, role, answers…"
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
              <table className="min-w-[1040px] w-full text-sm">
                <thead className="bg-slate-50 text-xs uppercase tracking-wider text-slate-500">
                  <tr>
                    <th className="text-left px-4 py-3">Applied</th>
                    <th className="text-left px-4 py-3">Candidate</th>
                    <th className="text-left px-4 py-3">Selected Role &amp; Form</th>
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
                            {r.created_at
                              ? new Date(r.created_at).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" })
                              : "—"}
                          </td>
                          <td className="px-4 py-3">
                            <div className="font-semibold text-slate-900">{r.full_name}</div>
                            <div className="text-xs text-slate-600">
                              {r.email}
                              {r.phone ? ` • ${r.phone}` : ""}
                            </div>
                          </td>
                          <td className="px-4 py-3">
                            <div className="font-semibold text-blue-900 text-xs">{r.position}</div>
                            {r.form_title && r.form_title !== r.position ? (
                              <div className="text-[11px] text-slate-500 mt-0.5">{r.form_title}</div>
                            ) : null}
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
                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => setDetailRow(r)}
                                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                              >
                                <Eye size={13} /> Inspect
                              </button>
                              <button
                                type="button"
                                onClick={() => handleDeleteApplication(r)}
                                title="Delete application"
                                className="inline-flex items-center rounded-lg border border-rose-200 bg-white p-1.5 text-rose-600 hover:bg-rose-50"
                              >
                                <Trash2 size={13} />
                              </button>
                            </div>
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
              Appears on the Home Notification Box &amp; /notifications page. Never include private applicant data.
            </p>
            <form onSubmit={handlePostAnnouncement} className="mt-4 space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Title *</label>
                <input
                  type="text"
                  required
                  value={notifTitle}
                  onChange={(e) => setNotifTitle(e.target.value)}
                  placeholder="e.g. GharCare Recruitment Drive Update"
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
                  placeholder="Write an announcement…"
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
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="inline-flex items-center rounded-lg bg-blue-50 border border-blue-200 px-2.5 py-0.5 text-xs font-semibold text-blue-800">
                      {detailRow.position}
                    </span>
                    {detailRow.form_title && detailRow.form_title !== detailRow.position ? (
                      <span className="text-xs text-slate-500">{detailRow.form_title}</span>
                    ) : null}
                  </div>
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
                      {Object.entries(detailRow.answers).map(([k, entry]: [string, any]) => {
                        const isFileEntry =
                          entry?.type === "file" ||
                          (typeof entry?.value === "string" && entry.value.startsWith("career/"));
                        return (
                          <div key={k} className="p-3">
                            <div className="text-xs font-semibold text-slate-500">{entry?.label ?? k}</div>
                            {isFileEntry && typeof entry?.value === "string" && entry.value ? (
                              <div className="mt-1.5 flex flex-wrap items-center gap-2">
                                <span className="text-xs text-slate-600 font-mono truncate max-w-xs">
                                  {entry?.fileName || entry.value.split("/").pop()}
                                </span>
                                <button
                                  type="button"
                                  onClick={() => downloadAttachmentByPath(entry.value)}
                                  className="inline-flex items-center gap-1 rounded-lg border border-blue-200 bg-blue-50 px-2.5 py-1 text-xs font-semibold text-blue-700 hover:bg-blue-100"
                                >
                                  <Download size={12} /> Download File
                                </button>
                              </div>
                            ) : (
                              <div className="mt-0.5 text-sm text-slate-900 whitespace-pre-wrap">
                                {Array.isArray(entry?.value)
                                  ? entry.value.join(", ")
                                  : typeof entry?.value === "boolean"
                                    ? entry.value
                                      ? "Yes"
                                      : "No"
                                    : String(entry?.value ?? "—")}
                              </div>
                            )}
                          </div>
                        );
                      })}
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
              <h3 className="text-lg font-bold text-slate-900 font-poppins">Publish Shortlist Notification</h3>
              <p className="text-xs text-slate-600 mt-1">
                Target: <strong>{selectedFormObj.title}</strong>
                {selectedRoleFilter !== "all" ? ` → ${selectedRoleFilter}` : " (All Roles)"}. Emails, phones, resumes, and CVs are NEVER exposed publicly.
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
                    <strong>Include shortlisted candidate display names</strong> (no email, phone, or CV files will be shown).
                  </span>
                </label>

                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">Custom Message (optional)</label>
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

      {/* ──────────────── GOOGLE-FORMS-STYLE LIVE PREVIEW MODAL ──────────────── */}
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
              className="w-full max-w-xl max-h-[85vh] overflow-y-auto rounded-2xl bg-slate-50 shadow-2xl border border-slate-200 p-6 space-y-3"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="rounded-2xl bg-white border border-slate-200 overflow-hidden">
                <div className="h-2 bg-gradient-to-r from-blue-600 to-indigo-600" />
                <div className="p-5 flex items-start justify-between gap-2">
                  <div>
                    <div className="text-[11px] font-bold text-blue-600 uppercase">Applicant View Preview</div>
                    <h3 className="text-xl font-bold text-slate-900 font-poppins mt-0.5">{draft.title || "Untitled Form"}</h3>
                    {draft.description ? <p className="mt-1 text-xs text-slate-600">{draft.description}</p> : null}
                  </div>
                  <button type="button" onClick={() => setShowPreview(false)} className="rounded-lg border p-1.5 text-slate-500 bg-white">
                    <X size={16} />
                  </button>
                </div>
              </div>

              {Object.keys(previewGroupedRoles).length > 0 ? (
                <div className="rounded-2xl bg-white border border-slate-200 p-4">
                  <label className="block text-xs font-bold text-slate-800 mb-1.5">
                    Select Job Role from Dropdown *
                  </label>
                  <select className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900">
                    <option value="">Choose a role…</option>
                    {Object.entries(previewGroupedRoles).map(([dept, roles]) => (
                      <optgroup key={dept} label={dept}>
                        {roles.map((r) => (
                          <option key={r.id} value={r.title}>
                            {r.title}
                          </option>
                        ))}
                      </optgroup>
                    ))}
                  </select>
                </div>
              ) : null}

              <div className="rounded-2xl bg-white border border-slate-200 p-4 space-y-1 text-xs text-slate-600">
                <div className="font-bold text-slate-800">Mandatory Details &amp; Documents</div>
                <div>• Full Name *, Email ID *, Phone Number *</div>
                <div>• Resume * (PDF/DOCX or Written) &nbsp;• CV * (Written or PDF/DOCX)</div>
              </div>

              {draft.fields.map((f) => {
                if (f.type === "section") {
                  return (
                    <div key={f.id} className="rounded-2xl bg-blue-950 text-white px-5 py-3.5">
                      <div className="text-sm font-bold">{f.label}</div>
                      {f.helpText ? <div className="text-xs text-blue-200 mt-0.5">{f.helpText}</div> : null}
                    </div>
                  );
                }
                return (
                  <div key={f.id} className="rounded-2xl bg-white border border-slate-200 p-4 space-y-2">
                    <div className="text-xs font-semibold text-slate-900">
                      {f.label} {f.required ? <span className="text-rose-500">*</span> : null}
                    </div>
                    {f.type === "select" ? (
                      <select className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs text-slate-700">
                        <option value="">Choose an option…</option>
                        {(f.options ?? []).map((opt) => (
                          <option key={opt} value={opt}>
                            {opt}
                          </option>
                        ))}
                      </select>
                    ) : f.type === "radio" ? (
                      <div className="space-y-1.5">
                        {(f.options ?? []).map((opt) => (
                          <div key={opt} className="flex items-center gap-2 text-xs text-slate-700">
                            <span className="h-3.5 w-3.5 rounded-full border border-slate-400 inline-block" />
                            <span>{opt}</span>
                          </div>
                        ))}
                      </div>
                    ) : f.type === "checkboxes" ? (
                      <div className="space-y-1.5">
                        {(f.options ?? []).map((opt) => (
                          <div key={opt} className="flex items-center gap-2 text-xs text-slate-700">
                            <span className="h-3.5 w-3.5 rounded border border-slate-400 inline-block" />
                            <span>{opt}</span>
                          </div>
                        ))}
                      </div>
                    ) : f.type === "scale" ? (
                      <div className="flex gap-1.5">
                        {[1, 2, 3, 4, 5].map((n) => (
                          <span key={n} className="h-8 w-8 rounded-lg border border-slate-300 inline-flex items-center justify-center text-xs font-semibold text-slate-600">
                            {n}
                          </span>
                        ))}
                      </div>
                    ) : f.type === "file" ? (
                      <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50 px-3 py-3 text-xs text-slate-500 flex items-center gap-2">
                        <Upload size={14} className="text-blue-600" />
                        <span>{f.helpText || "Upload PDF / Document / Image file"}</span>
                      </div>
                    ) : f.type === "textarea" ? (
                      <div className="h-14 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-[11px] text-slate-400">
                        {f.placeholder || "Long answer text…"}
                      </div>
                    ) : (
                      <div className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-[11px] text-slate-400">
                        {f.placeholder || `${f.type} answer…`}
                      </div>
                    )}
                  </div>
                );
              })}
            </motion.div>
          </motion.div>
        ) : null}
      </AnimatePresence>
    </AdminShell>
  );
}
