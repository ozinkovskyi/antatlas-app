import { useMemo, useState } from "react";
import { ExternalLink, Search, CheckCircle2, Clock } from "lucide-react";
import type { NeedsReviewItem } from "@/hooks/useFreshness";

interface NeedsReviewTableProps {
  items: NeedsReviewItem[];
}

const LANGUAGE_COLORS: Record<string, string> = {
  TypeScript: "bg-blue-500",
  JavaScript: "bg-yellow-400",
  Go: "bg-cyan-500",
  Python: "bg-green-500",
  Rust: "bg-orange-500",
  Java: "bg-red-500",
};

function formatDate(iso: string | null): string {
  if (!iso) return "—";
  return new Date(iso).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
}

export default function NeedsReviewTable({ items }: NeedsReviewTableProps) {
  const [search, setSearch] = useState("");

  const filtered = useMemo(() => {
    if (!search) return items;
    const q = search.toLowerCase();
    return items.filter(
      (i) =>
        i.repoName?.toLowerCase().includes(q) ||
        i.repoFullName?.toLowerCase().includes(q) ||
        i.title.toLowerCase().includes(q),
    );
  }, [items, search]);

  if (items.length === 0) {
    return (
      <div className="surface-card px-4 py-12 text-center">
        <CheckCircle2 className="h-6 w-6 text-success mx-auto mb-2" />
        <p className="text-sm font-medium text-foreground">No docs awaiting review</p>
        <p className="text-xs text-muted-foreground mt-1">Generated docs will appear here until you publish them in Confluence.</p>
      </div>
    );
  }

  return (
    <div className="surface-card overflow-hidden">
      {/* Search */}
      <div className="flex items-center gap-2 border-b border-border px-3" style={{ paddingBlock: "var(--density-card-py)" }}>
        <Search className="h-3.5 w-3.5 text-muted-foreground/50 shrink-0" />
        <input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search repositories…"
          className="flex-1 bg-transparent text-xs text-foreground placeholder:text-muted-foreground/40 focus:outline-none min-w-[120px]"
        />
        {search && (
          <button onClick={() => setSearch("")} className="text-2xs text-muted-foreground hover:text-foreground transition-colors">
            Clear
          </button>
        )}
      </div>

      {/* Header */}
      <div className="flex items-center gap-3 px-3 py-1.5 border-b border-border bg-surface-subtle text-2xs font-semibold text-text-secondary uppercase tracking-wider">
        <span className="flex-1">Repository</span>
        <span className="w-24">Language</span>
        <span className="w-28">Generated</span>
        <span className="w-32 text-right">Action</span>
      </div>

      {/* Rows */}
      {filtered.length === 0 ? (
        <div className="px-3 py-12 text-center">
          <Search className="h-5 w-5 text-muted-foreground/30 mx-auto mb-2" />
          <span className="text-xs text-muted-foreground">No results match your search</span>
        </div>
      ) : (
        <div className="divide-y divide-border">
          {filtered.map((item) => {
            const langColor = LANGUAGE_COLORS[item.language ?? ""] ?? "bg-muted-foreground/30";
            const confluenceUrl =
              item.siteUrl && item.confluencePageId
                ? `${item.siteUrl}/wiki/pages/${item.confluencePageId}`
                : null;

            return (
              <div
                key={item.id}
                className="flex items-center gap-3 px-3 hover:bg-muted/50 transition-colors"
                style={{ paddingBlock: "var(--density-card-py)" }}
              >
                {/* Repo info */}
                <div className="flex-1 min-w-0">
                  <div className="text-sm font-medium text-foreground truncate">{item.repoName ?? item.title}</div>
                  {item.repoFullName && (
                    <div className="text-2xs text-muted-foreground font-mono truncate">{item.repoFullName}</div>
                  )}
                </div>

                {/* Language */}
                <div className="w-24">
                  {item.language ? (
                    <span className="inline-flex items-center gap-1.5 text-xs text-text-secondary">
                      <span className={`h-2 w-2 rounded-full ${langColor}`} />
                      {item.language}
                    </span>
                  ) : (
                    <span className="text-xs text-muted-foreground">—</span>
                  )}
                </div>

                {/* Generated date */}
                <div className="w-28 flex items-center gap-1.5 text-xs text-muted-foreground">
                  <Clock className="h-3 w-3 shrink-0" />
                  {formatDate(item.generatedAt)}
                </div>

                {/* Action */}
                <div className="w-32 flex justify-end">
                  {confluenceUrl ? (
                    <a
                      href={confluenceUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 rounded-md border border-border px-2.5 py-1 text-2xs font-medium text-muted-foreground hover:border-accent/40 hover:text-accent hover:bg-accent/5 transition-colors"
                    >
                      <ExternalLink className="h-3 w-3" />
                      Review draft
                    </a>
                  ) : (
                    <span className="text-2xs text-muted-foreground">No link yet</span>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Footer */}
      <div className="border-t border-border px-3 bg-surface-subtle/30 text-2xs text-muted-foreground" style={{ paddingBlock: "var(--density-nav-py)" }}>
        {items.length} draft {items.length === 1 ? "doc" : "docs"} awaiting review · Publish in Confluence to move to freshness tracking
      </div>
    </div>
  );
}
