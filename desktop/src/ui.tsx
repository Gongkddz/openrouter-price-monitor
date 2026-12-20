import type { ButtonHTMLAttributes, ReactNode } from "react";
import { X, LoaderCircle, Inbox, CircleAlert, CircleCheck } from "lucide-react";

type Variant = "primary" | "secondary" | "ghost" | "danger" | "soft";

export function Button({
  variant = "secondary", size = "md", className = "", children, ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; size?: "sm" | "md" | "lg" }) {
  return (
    <button className={`btn btn-${variant} btn-${size} ${className}`} {...props}>
      {children}
    </button>
  );
}

export function Badge({
  tone = "neutral", children, dot = false, className = "",
}: { tone?: "neutral" | "blue" | "green" | "orange" | "red" | "violet" | "slate"; children: ReactNode; dot?: boolean; className?: string }) {
  return <span className={`badge badge-${tone} ${className}`}>{dot && <i className="badge-dot" />}{children}</span>;
}

export function Spinner({ size = 16 }: { size?: number }) {
  return <LoaderCircle size={size} className="spin" />;
}

export function LoadingBlock({ text = "正在加载…" }: { text?: string }) {
  return <div className="loading-block"><Spinner size={20} /><span>{text}</span></div>;
}

export function EmptyState({
  title, text, action, icon,
}: { title: string; text?: string; action?: ReactNode; icon?: ReactNode }) {
  return (
    <div className="empty-state">
      <div className="empty-icon">{icon || <Inbox size={24} />}</div>
      <strong>{title}</strong>
      {text && <p>{text}</p>}
      {action && <div className="empty-action">{action}</div>}
    </div>
  );
}

export function ErrorBanner({ text, action }: { text: string; action?: ReactNode }) {
  return (
    <div className="error-banner">
      <CircleAlert size={16} />
      <span>{text}</span>
      {action}
    </div>
  );
}

export function Notice({
  tone = "info", children, icon,
}: { tone?: "info" | "warn" | "success" | "danger"; children: ReactNode; icon?: ReactNode }) {
  return (
    <div className={`notice notice-${tone}`}>
      <span className="notice-icon">{icon || (tone === "success" ? <CircleCheck size={16} /> : tone === "info" ? null : <CircleAlert size={16} />)}</span>
      <div className="notice-content">{children}</div>
    </div>
  );
}

export function Modal({
  open, title, subtitle, onClose, children, footer, size = "md",
}: {
  open: boolean;
  title: string;
  subtitle?: string;
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode;
  size?: "sm" | "md" | "lg" | "xl";
}) {
  if (!open) return null;
  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <section className={`modal modal-${size}`} role="dialog" aria-modal="true" aria-label={title}>
        <header className="modal-head">
          <div>
            <h3>{title}</h3>
            {subtitle && <p>{subtitle}</p>}
          </div>
          <button className="icon-btn" onClick={onClose} aria-label="关闭"><X size={18} /></button>
        </header>
        <div className="modal-body">{children}</div>
        {footer && <footer className="modal-foot">{footer}</footer>}
      </section>
    </div>
  );
}

export function Segmented<T extends string>({
  value, options, onChange, size = "md",
}: { value: T; options: { value: T; label: ReactNode; title?: string }[]; onChange: (value: T) => void; size?: "sm" | "md" }) {
  return (
    <div className={`segmented segmented-${size}`} role="tablist">
      {options.map((item) => (
        <button
          key={item.value}
          role="tab"
          title={item.title}
          aria-selected={value === item.value}
          className={value === item.value ? "active" : ""}
          onClick={() => onChange(item.value)}
        >
          {item.label}
        </button>
      ))}
    </div>
  );
}

export function Toast({
  toast, onClose,
}: { toast: { type: "success" | "error" | "info"; text: string } | null; onClose: () => void }) {
  if (!toast) return null;
  return (
    <div className={`toast toast-${toast.type}`} role="status">
      {toast.type === "success" ? <CircleCheck size={17} /> : toast.type === "error" ? <CircleAlert size={17} /> : <span className="toast-dot" />}
      <span>{toast.text}</span>
      <button onClick={onClose} aria-label="关闭提示"><X size={14} /></button>
    </div>
  );
}

export function SectionTitle({ title, sub, right }: { title: string; sub?: string; right?: ReactNode }) {
  return (
    <div className="section-title">
      <div><h3>{title}</h3>{sub && <p>{sub}</p>}</div>
      {right && <div className="section-actions">{right}</div>}
    </div>
  );
}

export function Field({
  label, hint, children, className = "",
}: { label: string; hint?: string; children: ReactNode; className?: string }) {
  return (
    <label className={`field ${className}`}>
      <span className="field-label">{label}</span>
      {children}
      {hint && <span className="field-hint">{hint}</span>}
    </label>
  );
}

export function KeyValue({ label, children }: { label: string; children: ReactNode }) {
  return <div className="kv"><span>{label}</span><strong>{children}</strong></div>;
}
