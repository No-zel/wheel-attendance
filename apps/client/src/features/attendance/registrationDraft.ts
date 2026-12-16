export interface RegistrationDraft {
  name: string;
  department: string;
  rosterId: string | null;
}
const emptyDraft: RegistrationDraft = { name: '', department: '', rosterId: null };

export function readRegistrationDraft(eventCode?: string): RegistrationDraft {
  if (!eventCode) return emptyDraft;
  try {
    const raw = sessionStorage.getItem(`wheel:registration:${eventCode}`);
    if (!raw) return emptyDraft;
    const draft: Partial<Record<keyof RegistrationDraft, unknown>> | null = JSON.parse(raw);
    if (typeof draft?.name !== 'string' || typeof draft.department !== 'string') return emptyDraft;
    return {
      name: draft.name,
      department: draft.department,
      rosterId: typeof draft.rosterId === 'string' ? draft.rosterId : null,
    };
  } catch {
    return emptyDraft;
  }
}

export function saveRegistrationDraft(eventCode?: string, draft?: RegistrationDraft) {
  if (!eventCode) return;
  const key = `wheel:registration:${eventCode}`;
  try {
    if (draft && (draft.name || draft.department))
      sessionStorage.setItem(key, JSON.stringify(draft));
    else sessionStorage.removeItem(key);
  } catch {
    // The form still keeps its draft in React state when browser storage is unavailable.
  }
}
