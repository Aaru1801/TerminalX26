import type { ButtonHTMLAttributes, HTMLAttributes, ReactNode } from 'react';
import { ArrowUpRight } from 'lucide-react';

export type Tone = 'good' | 'maybe' | 'bad' | 'neutral' | 'accent';

export function Card({ className = '', children, ...rest }: HTMLAttributes<HTMLDivElement>) {
  return (
    <div className={`card ${className}`} {...rest}>
      {children}
    </div>
  );
}

export function Pill({ tone = 'neutral', children, className = '' }: { tone?: Tone; children: ReactNode; className?: string }) {
  return <span className={`pill tone-${tone} ${className}`}>{children}</span>;
}

export function StatusDot({ tone = 'neutral', label }: { tone?: Tone; label?: string }) {
  return <span className={`dot tone-${tone}`} role={label ? 'img' : undefined} aria-label={label} aria-hidden={label ? undefined : true} />;
}

type BtnProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: 'primary' | 'secondary' | 'ghost';
  arrow?: boolean;
  size?: 'md' | 'sm';
};

export function Button({ variant = 'secondary', arrow, size = 'md', className = '', children, ...rest }: BtnProps) {
  return (
    <button className={`btn btn-${variant} btn-${size} ${arrow ? 'has-arrow' : ''} ${className}`} {...rest}>
      <span>{children}</span>
      {arrow && (
        <span className="btn-arrow" aria-hidden="true">
          <ArrowUpRight size={14} strokeWidth={2.25} />
        </span>
      )}
    </button>
  );
}

export function Segmented<T extends string>({ value, options, onChange, label, className = '' }: {
  value: T;
  options: { value: T; label: ReactNode; className?: string }[];
  onChange: (v: T) => void;
  label: string;
  className?: string;
}) {
  return (
    <div className={`seg ${className}`} role="tablist" aria-label={label}>
      {options.map((o) => (
        <button
          key={o.value}
          role="tab"
          aria-selected={value === o.value}
          className={`seg-item ${o.className ?? ''}`}
          onClick={() => onChange(o.value)}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}
