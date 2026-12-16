'use client';

import React from 'react';
import { CheckCircle2, Sparkles } from 'lucide-react';

export interface BlogArticleBodyProps {
  excerpt?: string;
  takeaways?: string[];
  content: string[];
  compact?: boolean;
}

function isHeadingLine(line: string): boolean {
  const trimmed = line.trim();
  if (!trimmed || trimmed.length > 95) return false;
  if (/^[•\-*]\s+/.test(trimmed)) return false;
  if (/^(?:Q:|Short Answer:|Quick Answer:|Detailed Explanation:)/i.test(trimmed)) return false;
  // Numbered section heading or concise title line without terminal sentence punctuation
  if (/^\d+\.\s+[A-Z0-9]/.test(trimmed) && !/[.!?]$/.test(trimmed)) return true;
  if (!/[.,;!?]$/.test(trimmed) && trimmed.split(/\s+/).length <= 12) return true;
  return false;
}

function renderFormattedBlock(block: string, idx: number, compact?: boolean) {
  const lines = block
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);

  if (lines.length === 0) return null;

  const elements: React.ReactNode[] = [];
  let lineIdx = 0;

  // Treat the first line as a section heading when followed by body lines or formatted as a clear section title
  if (lines.length > 1 && isHeadingLine(lines[0])) {
    elements.push(
      <h3
        key={`${idx}-h`}
        className={`${
          compact ? 'text-base sm:text-lg' : 'text-lg sm:text-xl'
        } font-bold text-[#041614] dark:text-white tracking-tight pt-2`}
      >
        {lines[0]}
      </h3>
    );
    lineIdx = 1;
  } else if (lines.length === 1 && isHeadingLine(lines[0])) {
    return (
      <h3
        key={idx}
        className={`${
          compact ? 'text-base sm:text-lg' : 'text-lg sm:text-xl'
        } font-bold text-[#041614] dark:text-white tracking-tight pt-3`}
      >
        {lines[0]}
      </h3>
    );
  }

  let bulletBuffer: string[] = [];
  const flushBullets = (keyPrefix: string) => {
    if (bulletBuffer.length === 0) return;
    const items = [...bulletBuffer];
    bulletBuffer = [];
    elements.push(
      <ul key={keyPrefix} className="space-y-2 pl-1">
        {items.map((item, bIdx) => (
          <li key={bIdx} className="flex items-start gap-2.5 text-gray-600 dark:text-gray-300 leading-relaxed">
            <span className="mt-2 h-1.5 w-1.5 rounded-full bg-[#059669] shrink-0" />
            <span>{item}</span>
          </li>
        ))}
      </ul>
    );
  };

  for (let i = lineIdx; i < lines.length; i++) {
    const line = lines[i];
    if (/^[•\-*]\s+/.test(line)) {
      bulletBuffer.push(line.replace(/^[•\-*]\s+/, '').trim());
    } else {
      flushBullets(`${idx}-b-${i}`);
      if (/^Q:\s*/i.test(line)) {
        elements.push(
          <h3
            key={`${idx}-q-${i}`}
            className={`${
              compact ? 'text-base sm:text-lg' : 'text-lg sm:text-xl'
            } font-bold text-[#041614] dark:text-white pt-2`}
          >
            {line}
          </h3>
        );
      } else {
        elements.push(
          <p key={`${idx}-p-${i}`} className="leading-relaxed text-gray-600 dark:text-gray-300">
            {line}
          </p>
        );
      }
    }
  }

  flushBullets(`${idx}-b-end`);

  return (
    <div key={idx} className="space-y-3">
      {elements}
    </div>
  );
}

export default function BlogArticleBody({
  excerpt,
  takeaways,
  content,
  compact = false,
}: BlogArticleBodyProps) {
  const cleanTakeaways = Array.isArray(takeaways)
    ? takeaways.map((item) => item.trim()).filter(Boolean)
    : [];

  return (
    <div className="space-y-6">
      {excerpt && (
        <p
          className={`${
            compact ? 'text-sm sm:text-base p-4 sm:p-5' : 'text-base sm:text-lg p-6 sm:p-7'
          } font-medium text-[#041614] dark:text-white bg-emerald-50/70 dark:bg-emerald-950/40 rounded-2xl border-l-4 border-[#059669] shadow-sm leading-relaxed`}
        >
          {excerpt}
        </p>
      )}

      {cleanTakeaways.length > 0 && (
        <div
          className={`${
            compact ? 'p-4 sm:p-5' : 'p-6'
          } rounded-2xl bg-[#F8FAFC] dark:bg-white/[0.03] border border-emerald-200/70 dark:border-emerald-500/20 space-y-3`}
        >
          <div className="flex items-center gap-2 text-xs font-extrabold uppercase tracking-wider text-[#059669] dark:text-emerald-400">
            <Sparkles className="w-3.5 h-3.5" />
            <span>Key Takeaways</span>
          </div>
          <ul className="space-y-2.5">
            {cleanTakeaways.map((item, idx) => (
              <li
                key={idx}
                className="flex items-start gap-2.5 text-sm text-[#041614] dark:text-gray-200 leading-relaxed"
              >
                <CheckCircle2 className="w-4 h-4 text-[#059669] dark:text-emerald-400 shrink-0 mt-0.5" />
                <span>{item}</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="space-y-5 pt-1">
        {content.map((paragraph, idx) => renderFormattedBlock(paragraph, idx, compact))}
      </div>
    </div>
  );
}
