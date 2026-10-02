/**
 * Shared primitives for project case-study pages.
 *
 * These lived inline in NixtlaCaseStudy.tsx while it was the only project page.
 * CaseStudyScaffold.tsx says to lift them out when the second page is built, so
 * the two cannot drift: Marker, Reveal and TextLink define the editorial
 * language (folio + tracked caps on a hairline, scroll reveal, green-anchored
 * underline), and a copy of that language in two files is a copy that will
 * disagree eventually.
 *
 * Anything project-specific stays in the project's own component.
 */
import React from "react";
import { motion, useReducedMotion } from "framer-motion";

export const EASE = [0.16, 1, 0.3, 1] as const;

/** Editorial section marker: a folio number and tracked Neue Haas caps on a rule. */
export function Marker({ index, children }: { index: string; children: React.ReactNode }) {
  return (
    <div className="flex items-baseline gap-5 mb-12">
      <span
        className="text-[0.75rem]"
        style={{ fontFamily: "var(--font-display)", color: "var(--accent-secondary)", fontWeight: 500 }}
      >
        {index}
      </span>
      <span
        className="text-[0.75rem] uppercase tracking-[0.26em]"
        style={{ fontFamily: "var(--font-display)", color: "var(--accent-tertiary)", fontWeight: 500 }}
      >
        {children}
      </span>
      <span className="h-px flex-1 translate-y-[-2px]" style={{ background: "rgba(216,207,196,0.16)" }} />
    </div>
  );
}

export function Reveal({
  children,
  delay = 0,
  className,
}: {
  children: React.ReactNode;
  delay?: number;
  className?: string;
}) {
  const rm = useReducedMotion();
  return (
    <motion.div
      className={className}
      initial={rm ? false : { opacity: 0, y: 20 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, margin: "-70px" }}
      transition={{ duration: 0.7, delay, ease: EASE }}
    >
      {children}
    </motion.div>
  );
}

/** Underlined text link with the site's green anchor-highlight. */
export function TextLink({
  href,
  children,
  external,
}: {
  href: string;
  children: React.ReactNode;
  external?: boolean;
}) {
  return (
    <a
      href={href}
      {...(external ? { target: "_blank", rel: "noreferrer" } : {})}
      className="group relative inline-block text-[0.75rem] uppercase tracking-[0.18em]"
      style={{ fontFamily: "var(--font-display)", color: "var(--color-text)", fontWeight: 500 }}
    >
      {children}
      <span className="absolute left-0 -bottom-1 h-px w-full scale-x-0 group-hover:scale-x-100 origin-left transition-transform duration-300 bg-[var(--accent-primary)]" />
    </a>
  );
}

/** Full-width hairline used between sections. */
export function Rule({ className = "my-24" }: { className?: string }) {
  return <div className={`h-px ${className}`} style={{ background: "rgba(216,207,196,0.12)" }} />;
}
