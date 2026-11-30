export class AppError extends Error {
  constructor(
    message: string,
    public code: "bad_request" | "unauthorized" | "forbidden" | "not_found" | "conflict" | "rate_limited" | "integration" = "bad_request",
    public fieldErrors?: Record<string, string>,
  ) {
    super(message);
    this.name = "AppError";
  }
}

export const forbidden = (msg = "You do not have permission to do that.") => new AppError(msg, "forbidden");
export const notFound = (what = "Record") => new AppError(`${what} not found.`, "not_found");
export const conflict = (msg: string) => new AppError(msg, "conflict");
export const badRequest = (msg: string, fieldErrors?: Record<string, string>) => new AppError(msg, "bad_request", fieldErrors);

export function errorMessage(err: unknown) {
  if (err instanceof AppError) return err.message;
  if (err && typeof err === "object" && "code" in err) {
    const code = (err as { code?: string }).code;
    if (code === "23P01") return "That time overlaps another booking for the same bay or technician.";
    if (code === "23505") return "A record with those details already exists.";
    if (code === "23503") return "This record is linked to other records and cannot be changed that way.";
    if (code === "23514") return "The values entered are outside the allowed range.";
  }
  const cause = (err as { cause?: { code?: string } })?.cause;
  if (cause?.code === "23P01") return "That time overlaps another booking for the same bay or technician.";
  if (cause?.code === "23505") return "A record with those details already exists.";
  console.error(err);
  return "Something went wrong. Please try again.";
}

export function pgErrorCode(err: unknown): string | undefined {
  const e = err as { code?: string; cause?: { code?: string } };
  return e?.code ?? e?.cause?.code;
}
