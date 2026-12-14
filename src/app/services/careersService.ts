import { supabase } from "../lib/supabase";
import { getJson, postJson, resolveApiAuthToken } from "./apiClient";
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
