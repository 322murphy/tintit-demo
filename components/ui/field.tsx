import { cn } from "@/lib/utils";

export const inputClass =
  "block w-full rounded-lg border border-border-strong bg-surface px-3 py-2 text-sm text-fg placeholder:text-faint shadow-sm focus:border-ring focus:outline-none focus:ring-2 focus:ring-ring/30 disabled:opacity-60 aria-[invalid=true]:border-danger";

export function Label({ htmlFor, children, required, className }: { htmlFor?: string; children: React.ReactNode; required?: boolean; className?: string }) {
  return (
    <label htmlFor={htmlFor} className={cn("mb-1 block text-sm font-medium text-fg", className)}>
      {children}
      {required ? <span className="ml-0.5 text-danger" aria-hidden="true">*</span> : null}
    </label>
  );
}

export function Field({
  label,
  name,
  error,
  hint,
  required,
  className,
  children,
}: {
  label?: React.ReactNode;
  name: string;
  error?: string;
  hint?: React.ReactNode;
  required?: boolean;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <div className={className}>
      {label ? (
        <Label htmlFor={name} required={required}>
          {label}
        </Label>
      ) : null}
      {children}
      {hint && !error ? <p className="mt-1 text-xs text-muted">{hint}</p> : null}
      {error ? (
        <p id={`${name}-error`} className="mt-1 text-xs font-medium text-danger" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}

type InputProps = React.InputHTMLAttributes<HTMLInputElement> & { label?: React.ReactNode; error?: string; hint?: React.ReactNode; wrapperClassName?: string; ref?: React.Ref<HTMLInputElement> };

export function Input({ label, error, hint, name, id, required, wrapperClassName, className, ...props }: InputProps) {
  const fid = id ?? name ?? "";
  return (
    <Field label={label} name={fid} error={error} hint={hint} required={required} className={wrapperClassName}>
      <input id={fid} name={name} required={required} aria-invalid={error ? true : undefined} aria-describedby={error ? `${fid}-error` : undefined} className={cn(inputClass, className)} {...props} />
    </Field>
  );
}

type TextareaProps = React.TextareaHTMLAttributes<HTMLTextAreaElement> & { label?: React.ReactNode; error?: string; hint?: React.ReactNode; wrapperClassName?: string; ref?: React.Ref<HTMLTextAreaElement> };

export function Textarea({ label, error, hint, name, id, required, wrapperClassName, className, rows = 3, ...props }: TextareaProps) {
  const fid = id ?? name ?? "";
  return (
    <Field label={label} name={fid} error={error} hint={hint} required={required} className={wrapperClassName}>
      <textarea id={fid} name={name} rows={rows} required={required} aria-invalid={error ? true : undefined} className={cn(inputClass, "min-h-[80px]", className)} {...props} />
    </Field>
  );
}

type SelectProps = React.SelectHTMLAttributes<HTMLSelectElement> & {
  label?: React.ReactNode;
  error?: string;
  hint?: React.ReactNode;
  options: { value: string; label: string; disabled?: boolean }[];
  placeholder?: string;
  wrapperClassName?: string;
};

export function Select({ label, error, hint, name, id, required, options, placeholder, wrapperClassName, className, ...props }: SelectProps) {
  const fid = id ?? name ?? "";
  return (
    <Field label={label} name={fid} error={error} hint={hint} required={required} className={wrapperClassName}>
      <select id={fid} name={name} required={required} aria-invalid={error ? true : undefined} className={cn(inputClass, "pr-8", className)} {...props}>
        {placeholder !== undefined ? <option value="">{placeholder}</option> : null}
        {options.map((o) => (
          <option key={o.value} value={o.value} disabled={o.disabled}>
            {o.label}
          </option>
        ))}
      </select>
    </Field>
  );
}

export function Checkbox({ label, name, defaultChecked, hint, value = "on", className, disabled }: { label: React.ReactNode; name: string; defaultChecked?: boolean; hint?: React.ReactNode; value?: string; className?: string; disabled?: boolean }) {
  return (
    <label className={cn("flex cursor-pointer items-start gap-2.5 text-sm", disabled && "cursor-not-allowed opacity-60", className)}>
      <input type="checkbox" name={name} value={value} defaultChecked={defaultChecked} disabled={disabled} className="mt-0.5 size-4 rounded border-border-strong accent-[var(--brand)]" />
      <span>
        <span className="font-medium text-fg">{label}</span>
        {hint ? <span className="block text-xs text-muted">{hint}</span> : null}
      </span>
    </label>
  );
}
