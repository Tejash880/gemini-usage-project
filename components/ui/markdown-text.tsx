"use client";

import React from "react";

function renderInline(text: string): React.ReactNode[] {
  const tokens = text.split(/(\*\*[^*]+\*\*|\*[^*\n]+\*|`[^`]+`)/g);
  return tokens.map((tok, i) => {
    if (tok.startsWith("**") && tok.endsWith("**") && tok.length > 4) {
      return <strong key={i} className="font-semibold text-text-primary">{tok.slice(2, -2)}</strong>;
    }
    if (tok.startsWith("*") && tok.endsWith("*") && tok.length > 2) {
      return <em key={i} className="italic text-text-primary">{tok.slice(1, -1)}</em>;
    }
    if (tok.startsWith("`") && tok.endsWith("`") && tok.length > 2) {
      return (
        <code key={i} className="rounded bg-elevated px-1.5 py-0.5 font-mono text-[0.85em] text-accent">
          {tok.slice(1, -1)}
        </code>
      );
    }
    return tok;
  });
}

export function MarkdownText({ content }: { content: string }) {
  const lines = content.split("\n");
  const blocks: React.ReactNode[] = [];
  let listItems: string[] = [];

  function flushList(keyBase: number) {
    if (listItems.length === 0) return;
    blocks.push(
      <ul key={`ul_${keyBase}`} className="my-1.5 list-disc space-y-1 pl-5">
        {listItems.map((item, idx) => (
          <li key={idx}>{renderInline(item)}</li>
        ))}
      </ul>
    );
    listItems = [];
  }

  lines.forEach((rawLine, idx) => {
    const line = rawLine.trimEnd();
    const trimmed = line.trim();

    if (/^[-*_]{3,}$/.test(trimmed)) {
      flushList(idx);
      blocks.push(<hr key={`hr_${idx}`} className="my-2 border-border" />);
      return;
    }

    if (trimmed.startsWith("### ")) {
      flushList(idx);
      blocks.push(
        <h4 key={`h4_${idx}`} className="mt-3 mb-1 text-sm font-semibold text-text-primary">
          {renderInline(trimmed.slice(4))}
        </h4>
      );
      return;
    }

    if (trimmed.startsWith("## ")) {
      flushList(idx);
      blocks.push(
        <h3 key={`h3_${idx}`} className="mt-4 mb-1.5 text-base font-semibold text-accent">
          {renderInline(trimmed.slice(3))}
        </h3>
      );
      return;
    }

    if (trimmed.startsWith("# ")) {
      flushList(idx);
      blocks.push(
        <h2 key={`h2_${idx}`} className="mt-4 mb-2 text-lg font-semibold text-text-primary">
          {renderInline(trimmed.slice(2))}
        </h2>
      );
      return;
    }

    const bulletMatch = trimmed.match(/^([*\-•]|\d+\.)\s+(.*)$/);
    if (bulletMatch) {
      listItems.push(bulletMatch[2] ?? "");
      return;
    }

    flushList(idx);
    if (!trimmed) {
      blocks.push(<div key={`sp_${idx}`} className="h-2" />);
    } else {
      blocks.push(
        <p key={`p_${idx}`} className="leading-relaxed">
          {renderInline(line)}
        </p>
      );
    }
  });

  flushList(lines.length);
  return <div className="space-y-1">{blocks}</div>;
}
