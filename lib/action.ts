import { z } from "zod";
import { AppError, errorMessage } from "@/lib/errors";

/** Uniform result for server actions used with useActionState. */
export type ActionState = {
  ok: boolean;
  message?: string;
  error?: string;
  fieldErrors?: Record<string, string>;
  data?: Record<string, unknown>;
  /** Incremented on each submission so clients can react to repeated results. */
  at?: number;
};

export const initialActionState: ActionState = { ok: false };

export function formToObject(form: FormData) {
  const out: Record<string, unknown> = {};
  for (const [key, value] of form.entries()) {
    if (key.startsWith("$ACTION")) continue;
    if (key.endsWith("[]")) {
      const k = key.slice(0, -2);
      (out[k] as unknown[] | undefined) ? (out[k] as unknown[]).push(value) : (out[k] = [value]);
    } else out[key] = value;
  }
  return out;
}

export function zodFieldErrors(err: z.ZodError) {
  const out: Record<string, string> = {};
  for (const issue of err.issues) {
    const k = issue.path.join(".");
    if (!out[k]) out[k] = issue.message;
  }
  return out;
}

/**
 * Wraps a server action body: validates FormData with a Zod schema, converts
 * thrown AppErrors / DB constraint errors to friendly messages.
 */
export async function runAction<S extends z.ZodTypeAny>(
  schema: S,
  form: FormData,
  fn: (input: z.output<S>) => Promise<Partial<ActionState> | void>,
): Promise<ActionState> {
  const parsed = schema.safeParse(formToObject(form));
  if (!parsed.success) return { ok: false, error: "Please fix the highlighted fields.", fieldErrors: zodFieldErrors(parsed.error), at: Date.now() };
  try {
    const res = await fn(parsed.data);
    return { ok: true, ...(res ?? {}), at: Date.now() };
  } catch (err) {
    if (isRedirectError(err)) throw err;
    return { ok: false, error: errorMessage(err), fieldErrors: err instanceof AppError ? err.fieldErrors : undefined, at: Date.now() };
  }
}

export function isRedirectError(err: unknown) {
  return Boolean(err && typeof err === "object" && "digest" in err && String((err as { digest?: string }).digest).startsWith("NEXT_REDIRECT"));
}

/** Common Zod helpers for form inputs. */
export const zf = {
  str: (max = 500) => z.string().trim().max(max),
  req: (label = "This field", max = 500) => z.string().trim().min(1, `${label} is required`).max(max),
  optStr: (max = 2000) =>
    z
      .string()
      .trim()
      .max(max)
      .optional()
      .transform((v) => (v ? v : null)),
  email: () =>
    z
      .string()
      .trim()
      .toLowerCase()
      .email("Enter a valid email")
      .or(z.literal(""))
      .optional()
      .transform((v) => (v ? v : null)),
  int: (min = 0, max = 1_000_000_000) => z.coerce.number().int().min(min).max(max),
  optInt: () =>
    z
      .union([z.literal(""), z.coerce.number().int()])
      .optional()
      .transform((v) => (v === "" || v === undefined ? null : v)),
  num: (min = 0) => z.coerce.number().min(min),
  money: () =>
    z
      .string()
      .trim()
      .regex(/^-?\$?[\d,]*(\.\d{0,2})?$/, "Enter an amount like 125.00")
      .transform((v) => {
        const c = v.replace(/[$,]/g, "");
        if (!c) return 0;
        const [w, f = ""] = c.replace("-", "").split(".");
        const cents = Number(w || "0") * 100 + Number(f.padEnd(2, "0"));
        return c.startsWith("-") ? -cents : cents;
      }),
  bool: () =>
    z
      .union([z.literal("on"), z.literal("true"), z.literal("false"), z.literal("1"), z.literal("0"), z.literal("")])
      .optional()
      .transform((v) => v === "on" || v === "true" || v === "1"),
  uuid: () => z.string().uuid(),
  optUuid: () =>
    z
      .string()
      .uuid()
      .or(z.literal(""))
      .optional()
      .transform((v) => (v ? v : null)),
  date: () => z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD"),
  optDate: () =>
    z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/)
      .or(z.literal(""))
      .optional()
      .transform((v) => (v ? v : null)),
};
