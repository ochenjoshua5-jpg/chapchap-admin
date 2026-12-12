/**
 * Wire format shared by server actions and the `<ActionForm>` client component.
 * Errors are deliberately coarse: validation messages are safe, everything else
 * is a fixed string so internal SQL/PG detail never reaches the browser.
 */
export type FieldErrors = Record<string, string[]>;

export type ActionResult<T = undefined> =
  | { ok: true; data: T }
  | { ok: false; error: string; fields?: FieldErrors; code: ActionErrorCode };

export type ActionErrorCode =
  | "unauthorized"
  | "forbidden"
  | "mfa_required"
  | "validation"
  | "conflict"
  | "unavailable"
  | "internal";

export function actionOk<T>(data: T): ActionResult<T> {
  return { ok: true, data };
}

export function actionError<T = undefined>(
  code: ActionErrorCode,
  error: string,
  fields?: FieldErrors,
): ActionResult<T> {
  return fields ? { ok: false, code, error, fields } : { ok: false, code, error };
}

export function formValue(form: FormData, key: string): string {
  const value = form.get(key);
  return typeof value === "string" ? value.trim() : "";
}

/** Collect zod issues into the field-error shape accepted by ActionForm. */
export function fieldErrors(issues: Iterable<{ path: PropertyKey[]; message: string }>): FieldErrors {
  const out: FieldErrors = {};
  for (const issue of issues) {
    const key = issue.path.map(String).join(".") || "_form";
    (out[key] ??= []).push(issue.message);
  }
  return out;
}
