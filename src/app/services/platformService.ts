import { deleteJson, getJson, patchJson, postJson, putJson } from "./apiClient";

export type PricingItem = {
  id: number;
  service_key: string;
  service_name: string;
  plan_key: string;
  plan_name: string;
  price_inr: number;
};

export async function fetchPricing() {
  return getJson<{ ok: true; items: PricingItem[] }>("/api/pricing");
}

export async function createOrder(input: { pricingId: number; name: string; email: string }) {
  return postJson<typeof input, {
    ok: true;
    orderId: number;
    razorpay: { keyId: string; orderId: string; amount: number; currency: "INR" };
  }>("/api/orders", input);
}

export async function verifyPayment(input: {
  orderId: number;
  razorpayOrderId: string;
  razorpayPaymentId: string;
  razorpaySignature: string;
}) {
  return postJson<typeof input, { ok: true; invoiceNumber?: string; alreadyPaid?: boolean }>("/api/payments/verify", input);
}

export async function fetchPortalOrders() {
  return getJson<{ ok: true; items: any[] }>("/api/portal/orders");
}

export async function fetchAdminSummary() {
  return getJson<{ ok: true; totals: { orders: number; paidOrders: number; revenueInr: number } }>("/api/admin/summary");
}

export async function fetchAdminPortalStats() {
  return getJson<{ ok: true; stats: { totalUsers: number; contactSubmissions: number; hireSubmissions: number; careerApplications: number } }>("/api/admin/stats");
}

export async function fetchAdminUsers(page = 1, limit = 20) {
  return getJson<{ ok: true; items: any[]; total: number }>(`/api/admin/users?page=${page}&limit=${limit}`);
}

export async function updateUserRole(id: string, role: "admin" | "user") {
  return patchJson<{ role: string }, { ok: true }>(`/api/admin/users/${id}/role`, { role });
}

export async function fetchAdminOrders(search?: string) {
  const q = search ? `?search=${encodeURIComponent(search)}` : "";
  return getJson<{ ok: true; items: any[] }>(`/api/admin/orders${q}`);
}

export async function fetchAdminPricing() {
  return getJson<{ ok: true; items: any[] }>("/api/admin/pricing");
}

export async function upsertAdminPricing(
  input: {
    serviceKey: string;
    serviceName: string;
    planKey: string;
    planName: string;
    priceInr: number;
    isActive?: boolean;
    sortOrder?: number;
  }
) {
  return postJson<typeof input, { ok: true; id?: number }>("/api/admin/pricing", input);
}

export async function fetchAdminContactLeads() {
  return getJson<{ ok: true; items: any[] }>("/api/admin/leads/contact");
}

export async function fetchAdminHireLeads() {
  return getJson<{ ok: true; items: any[] }>("/api/admin/leads/hire");
}

export async function fetchAdminSubmissions(
  opts?: { type?: "contact" | "hire" | "career"; q?: string; limit?: number }
) {
  const params = new URLSearchParams();
  if (opts?.type) params.set("type", opts.type);
  if (opts?.q) params.set("q", opts.q);
  if (typeof opts?.limit === "number") params.set("limit", String(opts.limit));
  const q = params.toString();
  return getJson<{ ok: true; items: any[] }>(`/api/admin/submissions${q ? `?${q}` : ""}`);
}

export async function deleteAdminSubmission(id: number) {
  return deleteJson<{ ok: true }>(`/api/admin/submissions/${id}`);
}

export type SubmissionStatus = "new" | "reviewing" | "shortlisted" | "rejected" | "hired";

export async function updateAdminSubmissionStatus(id: number, status: SubmissionStatus) {
  return patchJson<{ status: SubmissionStatus }, { ok: true }>(`/api/admin/submissions/${id}/status`, { status });
}

export type CareerApplicationStatus = "new" | "reviewing" | "shortlisted" | "rejected" | "hired";

export type CareerFieldType =
  | "text"
  | "textarea"
  | "select"
  | "radio"
  | "checkbox"
  | "checkboxes"
  | "number"
  | "url"
  | "date"
  | "scale"
  | "file"
  | "section";

export type CareerFormField = {
  id: string;
  label: string;
  type: CareerFieldType;
  required: boolean;
  placeholder?: string;
  helpText?: string;
  options?: string[];
};

export type CareerFormRole = {
  id: string;
  title: string;
  department?: string;
  vacancies: number;
  isActive: boolean;
};

export type CareerForm = {
  id: number;
  created_at: string;
  updated_at: string;
  title: string;
  slug: string;
  department: string | null;
  employment_type: string | null;
  location: string | null;
  description: string | null;
  is_live: boolean;
  deadline: string | null;
  roles: CareerFormRole[];
  fields: CareerFormField[];
  total_applications?: number;
  shortlisted_count?: number;
};

export type UpsertCareerFormInput = {
  title: string;
  department?: string | null;
  employmentType?: string | null;
  location?: string | null;
  description?: string | null;
  isLive: boolean;
  deadline?: string | null;
  roles: CareerFormRole[];
  fields: CareerFormField[];
};

export type AdminCareerFormFilters = {
  forms: Array<{
    id: number;
    title: string;
    is_live: boolean;
    roles?: CareerFormRole[];
    total_count: number;
    shortlisted_count: number;
  }>;
  legacyPositions: Array<{
    position: string;
    total_count: number;
    shortlisted_count: number;
  }>;
  roleFilters?: Array<{
    title: string;
    department?: string;
    total_count: number;
    shortlisted_count: number;
  }>;
};

export async function fetchAdminCareerForms() {
  return getJson<{ ok: true; items: CareerForm[] }>("/api/admin/career-forms");
}

export async function createAdminCareerForm(input: UpsertCareerFormInput) {
  return postJson<UpsertCareerFormInput, { ok: true; id: number; form: CareerForm }>("/api/admin/career-forms", input);
}

export async function updateAdminCareerForm(id: number, input: UpsertCareerFormInput) {
  return putJson<UpsertCareerFormInput, { ok: true; form: CareerForm }>(`/api/admin/career-forms/${id}`, input);
}

export async function deleteAdminCareerForm(id: number) {
  return deleteJson<{ ok: true }>(`/api/admin/career-forms/${id}`);
}

export async function fetchAdminCareers(
  opts?: { q?: string; status?: CareerApplicationStatus; formId?: string; role?: string; limit?: number }
) {
  const params = new URLSearchParams();
  if (opts?.q) params.set("q", opts.q);
  if (opts?.status) params.set("status", opts.status);
  if (opts?.formId && opts.formId !== "all") params.set("formId", opts.formId);
  if (opts?.role && opts.role !== "all") params.set("role", opts.role);
  if (typeof opts?.limit === "number") params.set("limit", String(opts.limit));
  const q = params.toString();
  return getJson<{ ok: true; items: any[]; formFilters?: AdminCareerFormFilters }>(
    `/api/admin/careers${q ? `?${q}` : ""}`
  );
}

export async function publishShortlistNotification(
  formId: number,
  input?: { includeNames?: boolean; customMessage?: string; role?: string }
) {
  return postJson<
    { includeNames?: boolean; customMessage?: string; role?: string },
    { ok: true; id: number; shortlistedCount: number }
  >(`/api/admin/careers/forms/${formId}/publish-shortlist`, input ?? {});
}

export type AdminNotificationItem = {
  id: number;
  created_at: string;
  type: "career_form" | "shortlist" | "announcement";
  title: string;
  message: string;
  form_id: number | null;
  form_title?: string | null;
  is_published: boolean;
  metadata?: Record<string, unknown>;
};

export async function fetchAdminNotifications() {
  return getJson<{ ok: true; items: AdminNotificationItem[] }>("/api/admin/notifications");
}

export async function createAdminNotification(input: {
  type?: "announcement" | "career_form" | "shortlist";
  title: string;
  message: string;
  formId?: number | null;
}) {
  return postJson<typeof input, { ok: true; id: number }>("/api/admin/notifications", input);
}

export async function deleteAdminNotification(id: number) {
  return deleteJson<{ ok: true }>(`/api/admin/notifications/${id}`);
}

export type PublicNotificationItem = {
  id: number;
  created_at: string;
  type: "career_form" | "shortlist" | "announcement";
  title: string;
  message: string;
  form_id: number | null;
  form_title: string | null;
  form_slug: string | null;
  form_department: string | null;
  form_employment_type: string | null;
  form_location: string | null;
  form_is_live: boolean | null;
  form_deadline: string | null;
  metadata: {
    formTitle?: string | null;
    shortlistedCount?: number;
    shortlistedNames?: string[];
  };
};

export type PublicNotificationsResponse = {
  ok: true;
  items: PublicNotificationItem[];
  summary: {
    liveFormsCount: number;
    todayFormsCount: number;
    shortlistCount: number;
  };
  myApplicationsByFormId: Record<number, string>;
};

export async function fetchPublicNotifications(limit = 50) {
  return getJson<PublicNotificationsResponse>(`/api/notifications?limit=${limit}`);
}

export async function updateAdminCareerStatus(id: number, status: CareerApplicationStatus) {
  return patchJson<{ status: CareerApplicationStatus }, { ok: true }>(`/api/admin/careers/${id}`, { status });
}

/** Permanently delete a single career application and its uploaded storage objects. */
export async function deleteAdminCareerApplication(id: number) {
  return deleteJson<{ ok: true }>(`/api/admin/careers/${id}`);
}

/** Permanently remove all legacy (pre-form-builder) career applications. */
export async function clearAdminLegacyCareers() {
  return deleteJson<{ ok: true; deletedCount: number }>("/api/admin/careers/legacy/clear");
}

export async function createAdminCareerDownloadUrl(
  id: number,
  kind: "resume" | "cv",
  expiresInSeconds?: number
) {
  const params = new URLSearchParams();
  params.set("kind", kind);
  if (typeof expiresInSeconds === "number") params.set("expiresInSeconds", String(expiresInSeconds));
  const q = params.toString();
  return getJson<{ ok: true; url: string; expiresInSeconds: number }>(`/api/admin/careers/${id}/download-url?${q}`);
}

export async function createAdminResumesDownloadUrlByPath(
  path: string,
  expiresInSeconds?: number
) {
  return postJson<{ path: string; expiresInSeconds?: number }, { ok: true; url: string; expiresInSeconds: number }>(
    "/api/admin/resumes/download-url",
    { path, expiresInSeconds }
  );
}

export async function fetchAdminContent() {
  return getJson<{ ok: true; items: Array<{ key: string; value: unknown; updated_at: string }> }>("/api/admin/content");
}

export async function upsertAdminContent(input: { key: string; value: unknown }) {
  return putJson<typeof input, { ok: true }>("/api/admin/content", input);
}

export type CreateAdminAssetUploadUrlInput = {
  fileName: string;
  fileType: string;
  fileSize: number;
};

export type CreateAdminAssetUploadUrlResponse = {
  ok: true;
  bucket: string;
  path: string;
  token: string;
  signedUrl: string;
  publicUrl: string;
};

export async function createAdminAssetUploadUrl(input: CreateAdminAssetUploadUrlInput) {
  return postJson<CreateAdminAssetUploadUrlInput, CreateAdminAssetUploadUrlResponse>(
    "/api/admin/assets/upload-url",
    input
  );
}

export async function fetchPublicContent(keys: string[]) {
  const params = new URLSearchParams();
  if (keys.length) params.set("keys", keys.join(","));
  const q = params.toString();
  return getJson<{ ok: true; items: Array<{ key: string; value: unknown; updated_at: string }> }>(
    `/api/content${q ? `?${q}` : ""}`
  );
}
