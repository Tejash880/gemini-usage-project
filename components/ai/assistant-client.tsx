"use client";

import { useState } from "react";
import { Bot, Send, Sparkles } from "lucide-react";
import { toast } from "sonner";
import { en } from "@/lib/i18n/en";
import { cn } from "@/lib/utils/cn";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { MarkdownText } from "@/components/ui/markdown-text";
import { AiTradeRecorder, type RecorderConnectionOption } from "@/components/ai/ai-trade-recorder";
import type { AiMessage, PatternFinding } from "@/types/database";

const STARTER_PROMPTS = [
  "What is my biggest leak?",
  "How did I trade this week?",
  "Which strategy works best for me?",
] as const;

export function AssistantClient({
  initialMessages,
  connections = [],
  currency = "USD",
}: {
  initialMessages: AiMessage[];
  connections?: RecorderConnectionOption[];
  currency?: string;
}) {
  const [messages, setMessages] = useState<{ role: "user" | "assistant"; content: string }[]>(
    initialMessages.map((m) => ({ role: m.role, content: m.content }))
  );
  const [input, setInput] = useState("");
  const [streaming, setStreaming] = useState(false);
  const [patterns, setPatterns] = useState<PatternFinding[]>([]);
  const [loadingPatterns, setLoadingPatterns] = useState(false);
  const [leftTab, setLeftTab] = useState<"patterns" | "record">("record");

  async function runPatternAnalysis() {
    setLoadingPatterns(true);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 45_000);
    try {
      const res = await fetch("/api/ai/patterns", { method: "POST", signal: controller.signal });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error ?? "Pattern analysis failed.");
        return;
      }
      setPatterns(data.findings ?? []);
      toast.success("Patterns updated.");
    } catch (err) {
      if ((err as { name?: string })?.name === "AbortError") {
        toast.error("Pattern scan timed out after 45s. Please try again.");
      } else {
        toast.error("Network error during pattern analysis.");
      }
    } finally {
      clearTimeout(timer);
      setLoadingPatterns(false);
    }
  }

  async function sendMessage(text: string) {
    const trimmed = text.trim();
    if (!trimmed || streaming) return;
    setInput("");
    setMessages((prev) => [...prev, { role: "user", content: trimmed }, { role: "assistant", content: "" }]);
    setStreaming(true);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 45_000);

    try {
      const res = await fetch("/api/ai/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message: trimmed }),
        signal: controller.signal,
      });

      if (!res.ok) {
        const err = await res.json().catch(() => ({ error: "Chat request failed." }));
        toast.error(err.error ?? "Chat request failed.");
        setMessages((prev) => prev.slice(0, -1));
        return;
      }

      const reader = res.body?.getReader();
      if (!reader) return;
      const decoder = new TextDecoder();

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        const chunk = decoder.decode(value, { stream: true });
        setMessages((prev) => {
          const copy = [...prev];
          const last = copy[copy.length - 1];
          if (last && last.role === "assistant") {
            copy[copy.length - 1] = { ...last, content: last.content + chunk };
          }
          return copy;
        });
      }
    } catch (err) {
      if ((err as { name?: string })?.name === "AbortError") {
        toast.error("AI Coach response timed out. Please try again.");
      } else {
        toast.error("Network error while streaming response.");
      }
      setMessages((prev) => {
        const last = prev[prev.length - 1];
        return last && last.role === "assistant" && !last.content ? prev.slice(0, -1) : prev;
      });
    } finally {
      clearTimeout(timer);
      setStreaming(false);
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-col justify-between gap-2 sm:flex-row sm:items-center">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">AI Performance Coach</h1>
          <p className="text-sm text-text-secondary">Pattern detection and interactive coaching grounded in your trade journal.</p>
        </div>
      </div>

      {/* Left: AI Trade Recorder / Pattern cards, Right: Chat (stacked on mobile) */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="space-y-4 lg:col-span-5">
          <div className="flex rounded-lg border border-border bg-surface p-1">
            <button
              type="button"
              onClick={() => setLeftTab("record")}
              className={cn(
                "flex-1 rounded-md px-3 py-1.5 text-xs font-medium transition",
                leftTab === "record" ? "bg-accent text-white" : "text-text-secondary hover:text-text-primary"
              )}
            >
              Record Trade Data (AI)
            </button>
            <button
              type="button"
              onClick={() => setLeftTab("patterns")}
              className={cn(
                "flex-1 rounded-md px-3 py-1.5 text-xs font-medium transition",
                leftTab === "patterns" ? "bg-accent text-white" : "text-text-secondary hover:text-text-primary"
              )}
            >
              Detected Patterns
            </button>
          </div>

          {leftTab === "record" ? (
            <AiTradeRecorder connections={connections} currency={currency} compact />
          ) : (
            <Card>
            <CardHeader className="flex flex-row items-center justify-between gap-2">
              <div>
                <CardTitle>Detected Patterns</CardTitle>
                <CardDescription>Statistical leaks and edge rules</CardDescription>
              </div>
              <Button size="sm" onClick={runPatternAnalysis} disabled={loadingPatterns}>
                <Sparkles className="h-3.5 w-3.5" />
                {loadingPatterns ? "Scanning..." : "Scan"}
              </Button>
            </CardHeader>
            <CardContent className="space-y-3">
              {patterns.length === 0 ? (
                <p className="text-xs text-text-secondary">
                  Click Scan to detect behavioral patterns across weekday, hour, strategy, emotion, and post-loss performance.
                </p>
              ) : (
                patterns.map((p, idx) => (
                  <div key={idx} className="rounded-md border border-border bg-bg p-3.5 space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-semibold">{p.title}</span>
                      <span
                        className={cn(
                          "rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase",
                          p.severity === "high"
                            ? "bg-loss/15 text-loss"
                            : p.severity === "medium"
                              ? "bg-warning/15 text-warning"
                              : "bg-accent/15 text-accent"
                        )}
                      >
                        {p.severity}
                      </span>
                    </div>
                    <p className="text-xs text-text-secondary">{p.evidence}</p>
                    <p className="text-xs font-medium text-profit">Rule: {p.suggested_rule}</p>
                  </div>
                ))
              )}
            </CardContent>
          </Card>
          )}
        </div>

        <div className="lg:col-span-7">
          <Card className="flex h-[620px] flex-col">
            <CardHeader className="border-b border-border py-3.5">
              <div className="flex items-center gap-2 text-sm font-semibold">
                <Bot className="h-4 w-4 text-accent" />
                Performance Chat
              </div>
            </CardHeader>

            <div className="flex-1 space-y-3 overflow-y-auto p-4">
              {messages.length === 0 && (
                <div className="space-y-3 py-8 text-center">
                  <p className="text-sm text-text-secondary">Ask your coach anything about your execution, risk, or psychology.</p>
                  <div className="flex flex-wrap justify-center gap-2">
                    {STARTER_PROMPTS.map((prompt) => (
                      <button
                        key={prompt}
                        type="button"
                        onClick={() => sendMessage(prompt)}
                        className="rounded-full border border-border bg-elevated px-3 py-1.5 text-xs text-text-primary hover:border-accent"
                      >
                        {prompt}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {messages.map((m, i) => (
                <div key={i} className={cn("flex", m.role === "user" ? "justify-end" : "justify-start")}>
                  <div
                    className={cn(
                      "max-w-[85%] rounded-lg px-3.5 py-2.5 text-sm",
                      m.role === "user"
                        ? "whitespace-pre-wrap bg-accent text-white"
                        : "border border-border bg-bg text-text-primary"
                    )}
                  >
                    {m.content ? (
                      m.role === "assistant" ? (
                        <MarkdownText content={m.content} />
                      ) : (
                        m.content
                      )
                    ) : streaming ? (
                      "..."
                    ) : (
                      ""
                    )}
                  </div>
                </div>
              ))}
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                sendMessage(input);
              }}
              className="flex items-center gap-2 border-t border-border p-3"
            >
              <Input
                aria-label="Ask AI Coach"
                placeholder="Ask about your win rate, leaks, or mindset..."
                value={input}
                onChange={(e) => setInput(e.target.value)}
                disabled={streaming}
              />
              <Button type="submit" size="icon" disabled={streaming || !input.trim()} aria-label="Send message">
                <Send className="h-4 w-4" />
              </Button>
            </form>
          </Card>
        </div>
      </div>

      <p className="text-center text-xs text-text-secondary">{en.brand.aiDisclaimer}</p>
    </div>
  );
}
