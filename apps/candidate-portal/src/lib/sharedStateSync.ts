const SYNC_KEYS = [
  "bh_admin_jobs",
  "bh_admin_applications",
  "bh_admin_interviews",
  "bh_admin_staff",
  "bh_offers_list",
  "bh_global_screening_questions",
] as const;

export async function pullSharedAdminState(tenantSlug: string): Promise<boolean> {
  try {
    const res = await fetch(`/api/t/${encodeURIComponent(tenantSlug)}/admin-state`, {
      credentials: "include",
    });
    if (!res.ok) return false;
    const json = await res.json();
    const data = json?.data;
    if (!data || typeof data !== "object") return false;

    let changed = false;
    for (const key of SYNC_KEYS) {
      if (data[key] !== undefined && data[key] !== null) {
        const serialized = JSON.stringify(data[key]);
        if (localStorage.getItem(key) !== serialized) {
          localStorage.setItem(key, serialized);
          changed = true;
        }
      }
    }
    if (changed) {
      window.dispatchEvent(new Event("storage"));
    }
    return changed;
  } catch {
    return false;
  }
}

export async function pushSharedAdminState(
  tenantSlug: string,
  patch: Partial<Record<(typeof SYNC_KEYS)[number], unknown>>
): Promise<void> {
  try {
    await fetch(`/api/t/${encodeURIComponent(tenantSlug)}/admin-state`, {
      method: "PUT",
      headers: { "Content-Type": "application/json", "x-verity-csrf": "1" },
      credentials: "include",
      body: JSON.stringify(patch),
    });
  } catch {
    // ignore transient sync failure
  }
}
