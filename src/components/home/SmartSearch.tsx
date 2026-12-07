"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowRight, Search, SearchX, X } from "lucide-react";
import { getPopularTools, tools } from "@/config/tools";
import { searchTools } from "@/lib/tool-search";
import type { ToolCategory } from "@/types/tool";
import { cn } from "@/lib/utils";

const CATEGORY_LABELS: Record<ToolCategory, string> = {
  pdf: "PDF",
  image: "Image",
  smart: "Smart",
};

/**
 * Client-side instant search across all registered KagojKit tools with keyboard navigation.
 */
export function SmartSearch() {
  const router = useRouter();
  const containerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const [query, setQuery] = useState("");
  const [isOpen, setIsOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);

  const hasQuery = query.trim().length > 0;

  const results = useMemo(() => searchTools(tools, query), [query]);
  const quickSuggestions = useMemo(() => getPopularTools().slice(0, 4), []);

  useEffect(() => {
    const handlePointerDown = (event: MouseEvent) => {
      if (
        containerRef.current &&
        !containerRef.current.contains(event.target as Node)
      ) {
        setIsOpen(false);
        setActiveIndex(-1);
      }
    };

    document.addEventListener("mousedown", handlePointerDown);
    return () => document.removeEventListener("mousedown", handlePointerDown);
  }, []);

  const handleQueryChange = (value: string) => {
    setQuery(value);
    setIsOpen(true);
    setActiveIndex(value.trim().length > 0 ? 0 : -1);
  };

  const handleClear = () => {
    setQuery("");
    setActiveIndex(-1);
    setIsOpen(false);
    inputRef.current?.focus();
  };

  const handleKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Escape") {
      if (isOpen) {
        event.preventDefault();
        setIsOpen(false);
        setActiveIndex(-1);
      }
      return;
    }

    if (!hasQuery || results.length === 0) {
      return;
    }

    if (event.key === "ArrowDown") {
      event.preventDefault();
      setIsOpen(true);
      setActiveIndex((prev) => (prev < results.length - 1 ? prev + 1 : 0));
      return;
    }

    if (event.key === "ArrowUp") {
      event.preventDefault();
      setIsOpen(true);
      setActiveIndex((prev) => (prev > 0 ? prev - 1 : results.length - 1));
      return;
    }

    if (event.key === "Enter" && isOpen) {
      const targetIndex = activeIndex >= 0 ? activeIndex : 0;
      const targetTool = results[targetIndex];
      if (targetTool) {
        event.preventDefault();
        setIsOpen(false);
        router.push(targetTool.href);
      }
    }
  };

  const showResultsPanel = isOpen && hasQuery;
  const clampedActiveIndex =
    activeIndex >= 0 && activeIndex < results.length ? activeIndex : -1;

  return (
    <div ref={containerRef} className="relative mx-auto w-full max-w-2xl">
      <label htmlFor="tool-search-input" className="sr-only">
        Search PDF and image tools
      </label>

      <div className="relative flex items-center rounded-2xl border border-border bg-card shadow-sm transition-shadow focus-within:border-primary/50 focus-within:ring-2 focus-within:ring-ring">
        <Search
          className="pointer-events-none ml-4 h-5 w-5 shrink-0 text-muted-foreground"
          aria-hidden="true"
        />
        <input
          ref={inputRef}
          id="tool-search-input"
          type="text"
          value={query}
          onChange={(e) => handleQueryChange(e.target.value)}
          onFocus={() => setIsOpen(true)}
          onKeyDown={handleKeyDown}
          placeholder="Search tools (e.g., merge, 50kb, pdf to jpg, passport)..."
          autoComplete="off"
          role="combobox"
          aria-expanded={showResultsPanel}
          aria-controls="tool-search-results"
          aria-autocomplete="list"
          aria-activedescendant={
            showResultsPanel && clampedActiveIndex >= 0
              ? `search-result-${results[clampedActiveIndex].id}`
              : undefined
          }
          className="h-12 w-full bg-transparent px-3 text-sm text-foreground placeholder:text-muted-foreground focus:outline-none sm:h-13 sm:text-base"
        />
        {hasQuery ? (
          <button
            type="button"
            onClick={handleClear}
            aria-label="Clear search"
            className="mr-2.5 inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        ) : null}
      </div>

      {!hasQuery ? (
        <div className="mt-3 flex flex-wrap items-center justify-center gap-2 text-xs text-muted-foreground">
          <span>Popular:</span>
          {quickSuggestions.map((tool) => (
            <Link
              key={tool.id}
              href={tool.href}
              className="rounded-full border border-border bg-card px-3 py-1 font-medium text-foreground transition-colors hover:border-primary/40 hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              {tool.name}
            </Link>
          ))}
        </div>
      ) : null}

      {showResultsPanel ? (
        <div
          id="tool-search-results"
          role="listbox"
          aria-label="Search results"
          className="absolute inset-x-0 top-[calc(100%+0.5rem)] z-30 max-h-80 overflow-y-auto rounded-2xl border border-border bg-card p-2 text-left shadow-lg"
        >
          {results.length > 0 ? (
            <ul className="space-y-1">
              {results.map((tool, index) => {
                const Icon = tool.icon;
                const isActive = index === clampedActiveIndex;

                return (
                  <li
                    key={tool.id}
                    id={`search-result-${tool.id}`}
                    role="option"
                    aria-selected={isActive}
                  >
                    <Link
                      href={tool.href}
                      onClick={() => setIsOpen(false)}
                      onMouseEnter={() => setActiveIndex(index)}
                      className={cn(
                        "flex items-center justify-between gap-3 rounded-xl px-3 py-2.5 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                        isActive
                          ? "bg-secondary text-foreground"
                          : "hover:bg-secondary/70"
                      )}
                    >
                      <div className="flex min-w-0 items-center gap-3">
                        <span
                          className={cn(
                            "flex h-9 w-9 shrink-0 items-center justify-center rounded-lg",
                            tool.color
                          )}
                        >
                          <Icon className="h-4 w-4" aria-hidden="true" />
                        </span>
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="truncate text-sm font-semibold text-card-foreground">
                              {tool.name}
                            </span>
                            <span className="text-label shrink-0 rounded-full border border-border bg-muted px-2 py-0.5 text-muted-foreground">
                              {CATEGORY_LABELS[tool.category]}
                            </span>
                          </div>
                          <p className="truncate text-xs text-muted-foreground">
                            {tool.description}
                          </p>
                        </div>
                      </div>
                      <ArrowRight
                        className="h-4 w-4 shrink-0 text-muted-foreground"
                        aria-hidden="true"
                      />
                    </Link>
                  </li>
                );
              })}
            </ul>
          ) : (
            <div className="flex flex-col items-center gap-2 px-4 py-8 text-center">
              <SearchX
                className="h-6 w-6 text-muted-foreground"
                aria-hidden="true"
              />
              <p className="text-sm font-medium text-card-foreground">
                No tools found for &ldquo;{query.trim()}&rdquo;
              </p>
              <p className="text-xs text-muted-foreground">
                Try searching for terms like &ldquo;merge&rdquo;,
                &ldquo;50kb&rdquo;, &ldquo;pdf to jpg&rdquo;, or
                &ldquo;passport&rdquo;.
              </p>
            </div>
          )}
        </div>
      ) : null}
    </div>
  );
}

