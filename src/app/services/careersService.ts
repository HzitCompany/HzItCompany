import { supabase } from "../lib/supabase";
import { deleteJson, getJson, postJson, putJson, resolveApiAuthToken } from "./apiClient";
import type { CareerForm } from "./platformService";

export type CareerUploadKind = "resume" | "cv" | "attachment";

export type CreateCareerUploadUrlInput = {
  kind: CareerUploadKind;
  fileName: string;
  fileType: string;
  fileSize: number;
};

export type CreateCareerUploadUrlResponse = {
  ok: true;
  bucket: string;
  path: string;
  token: string;
  signedUrl: string;
};

async function getRequiredAuthToken() {
  let session: any = null;
  let sessionToken: string | null = null;

  try {
    const sessionRes = await supabase?.auth.getSession();
    session = sessionRes?.data?.session ?? null;
    sessionToken = session?.access_token ?? null;
  } catch {
    // Supabase session lock can timeout in some browsers/devtools modes.
    // Fall through to API token resolver/localStorage path.
  }

  // If no session token, try refreshing before falling back to localStorage.
  if (!sessionToken) {
    try {
      const refreshRes = await supabase?.auth.refreshSession();
      const refreshed = refreshRes?.data?.session ?? null;
      if (refreshed?.access_token) {
        sessionToken = refreshed.access_token;
        session = refreshed;
      }
    } catch {
      // Refresh can also hit LockManager issues — fall through.
    }
  }

  const token = sessionToken ?? (await resolveApiAuthToken());

  if (!token) {
    throw new Error("User not logged in. Please log in and try again.");
  }

  return token;
}

export async function createCareerUploadUrlAuthed(input: CreateCareerUploadUrlInput) {
  const token = await getRequiredAuthToken();
  return postJson<CreateCareerUploadUrlInput, CreateCareerUploadUrlResponse>("/api/careers/upload-url", input, { token });
}

export async function uploadFileToSignedUrl(signedUrl: string, file: File) {
  return uploadFileToSignedUrlWithProgress(signedUrl, file);
}

export function uploadFileToSignedUrlWithProgress(
  signedUrl: string,
  file: File,
  opts?: {
    onProgress?: (pct: number) => void;
    timeoutMs?: number;
    contentType?: string;
  }
): Promise<void> {
  const timeoutMs = opts?.timeoutMs ?? 120_000;
  const resolvedContentType = opts?.contentType || file.type || "application/octet-stream";

  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("PUT", signedUrl, true);
    xhr.timeout = timeoutMs;
    xhr.setRequestHeader("Content-Type", resolvedContentType);

    xhr.upload.onprogress = (evt) => {
      if (!evt.lengthComputable) return;
      const pct = Math.max(0, Math.min(100, Math.round((evt.loaded / evt.total) * 100)));
      opts?.onProgress?.(pct);
    };

    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) return resolve();
      const msg = (xhr.responseText || "").trim();
      reject(new Error(msg || `Upload failed (${xhr.status})`));
    };

    xhr.onerror = () => reject(new Error("Upload failed (network error)"));
    xhr.ontimeout = () => reject(new Error("Upload timed out. Please try again."));

    xhr.send(file);
  });
}

export type CareerApplyPayload = {
  formId?: number;
  selectedRole?: string;
  fullName: string;
  email: string;
  phone: string;
  position?: string;
  linkedinUrl?: string;
  whyHireYou?: string;
  message?: string;
  experience?: string;
  portfolioUrl?: string;
  resumeMode: "file" | "text";
  resumePath?: string;
  resumeText?: string;
  cvMode: "file" | "text";
  cvPath?: string;
  cvText?: string;
  answers?: Record<string, unknown>;
  honeypot?: string;
};

export type MyCareerApplication = {
  id: number;
  created_at: string;
  form_id: number | null;
  form_title: string | null;
  position: string;
  status: string;
};

export async function fetchPublicCareerForms() {
  return getJson<{ ok: true; items: CareerForm[] }>("/api/careers/forms", { token: "" });
}

export async function fetchPublicCareerForm(idOrSlug: string) {
  return getJson<{ ok: true; form: CareerForm }>(`/api/careers/forms/${encodeURIComponent(idOrSlug)}`, { token: "" });
}

export async function fetchMyCareerApplications() {
  const token = await getRequiredAuthToken();
  return getJson<{ ok: true; items: MyCareerApplication[] }>("/api/careers/my-applications", { token });
}

export async function submitCareerApplyAuthed(payload: CareerApplyPayload) {
  const token = await getRequiredAuthToken();
  return postJson<CareerApplyPayload, { ok: true; id?: number }>("/api/careers/apply", payload, { token });
}

// ── Auto-Backup & Draft Persistence (7-day retention >= 5 days, 5-min active window) ──

export const CAREER_DRAFT_ACTIVE_WINDOW_MS = 5 * 60 * 1000;
export const CAREER_DRAFT_RETENTION_MS = 7 * 24 * 60 * 60 * 1000;

export type CareerDraftData = {
  selectedRole?: string;
  fullName?: string;
  email?: string;
  phone?: string;
  message?: string;
  resumeMode?: "file" | "text";
  resumeText?: string;
  resumePath?: string;
  resumeFileName?: string;
  cvMode?: "file" | "text";
  cvText?: string;
  cvPath?: string;
  cvFileName?: string;
  answers?: Record<string, string | boolean | string[]>;
  attachmentMeta?: Record<string, { path?: string; fileName: string }>;
  filledCount?: number;
  totalCount?: number;
};

export type CareerDraftRecord = {
  id?: number | string;
  created_at?: string;
  updated_at: string;
  expires_at: string;
  form_id: number;
  form_title: string;
  form_slug?: string | null;
  is_live?: boolean | null;
  draft_data: CareerDraftData;
};

const DRAFT_KEY_PREFIX = "hz_career_draft_v1:";

function localDraftKey(userUid: string, formId: number | string) {
  return `${DRAFT_KEY_PREFIX}${userUid}:${Number(formId)}`;
}

export function saveLocalCareerDraft(
  userUid: string,
  formMeta: { id: number | string; title: string; slug?: string | null },
  draftData: CareerDraftData
): CareerDraftRecord | null {
  try {
    if (typeof window === "undefined" || !window.localStorage || !userUid) return null;
    const now = Date.now();
    const record: CareerDraftRecord = {
      form_id: Number(formMeta.id),
      form_title: formMeta.title,
      form_slug: formMeta.slug ?? null,
      is_live: true,
      updated_at: new Date(now).toISOString(),
      expires_at: new Date(now + CAREER_DRAFT_RETENTION_MS).toISOString(),
      draft_data: draftData,
    };
    window.localStorage.setItem(localDraftKey(userUid, formMeta.id), JSON.stringify(record));
    return record;
  } catch {
    return null;
  }
}

export function getLocalCareerDraft(userUid: string, formId: number | string): CareerDraftRecord | null {
  try {
    if (typeof window === "undefined" || !window.localStorage || !userUid) return null;
    const key = localDraftKey(userUid, formId);
    const raw = window.localStorage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as CareerDraftRecord;
    const exp = new Date(parsed.expires_at).getTime();
    if (!Number.isFinite(exp) || exp < Date.now()) {
      window.localStorage.removeItem(key);
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function listLocalCareerDrafts(userUid: string): CareerDraftRecord[] {
  try {
    if (typeof window === "undefined" || !window.localStorage || !userUid) return [];
    const prefix = `${DRAFT_KEY_PREFIX}${userUid}:`;
    const items: CareerDraftRecord[] = [];
    const now = Date.now();
    for (let i = 0; i < window.localStorage.length; i += 1) {
      const k = window.localStorage.key(i);
      if (!k || !k.startsWith(prefix)) continue;
      const raw = window.localStorage.getItem(k);
      if (!raw) continue;
      try {
        const parsed = JSON.parse(raw) as CareerDraftRecord;
        const exp = new Date(parsed.expires_at).getTime();
        if (!Number.isFinite(exp) || exp < now) {
          window.localStorage.removeItem(k);
          continue;
        }
        items.push(parsed);
      } catch {
        // ignore corrupted item
      }
    }
    return items.sort(
      (a, b) => new Date(b.updated_at).getTime() - new Date(a.updated_at).getTime()
    );
  } catch {
    return [];
  }
}

export function removeLocalCareerDraft(userUid: string, formId: number | string) {
  try {
    if (typeof window === "undefined" || !window.localStorage || !userUid) return;
    window.localStorage.removeItem(localDraftKey(userUid, formId));
  } catch {
    // ignore
  }
}

export async function fetchMyCareerDrafts() {
  const token = await getRequiredAuthToken();
  return getJson<{ ok: true; items: CareerDraftRecord[] }>("/api/careers/drafts", { token });
}

export async function fetchCareerFormDraft(formId: number | string) {
  const token = await getRequiredAuthToken();
  return getJson<{ ok: true; draft: CareerDraftRecord | null }>(`/api/careers/drafts/${Number(formId)}`, { token });
}

export async function saveCareerFormDraft(formId: number | string, data: CareerDraftData) {
  const token = await getRequiredAuthToken();
  return putJson<CareerDraftData, { ok: true; updatedAt?: string; expiresAt?: string }>(
    `/api/careers/drafts/${Number(formId)}`,
    data,
    { token }
  );
}

export async function deleteCareerFormDraft(formId: number | string) {
  const token = await getRequiredAuthToken();
  return deleteJson<{ ok: true }>(`/api/careers/drafts/${Number(formId)}`, { token });
}
