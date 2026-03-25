import { X, ExternalLink, GitCommit, FileText, User, Clock, ArrowRight, Pencil, FolderOpen } from "lucide-react";
import { motion, AnimatePresence } from "framer-motion";
import type { FreshnessItem } from "@/data/types";

interface DetailPanelProps {
  item: FreshnessItem;
  onClose: () => void;
}

export default function DetailPanel({ item, onClose }: DetailPanelProps) {
  const totalFiles = item.commits.reduce((acc, c) => acc + c.filesChanged.length, 0);

  return (
    <AnimatePresence>
      <div className="fixed inset-0 z-50 flex justify-end">
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.15 }}
          className="absolute inset-0 bg-foreground/5 backdrop-blur-[2px]"
          onClick={onClose}
        />
        <motion.div
          initial={{ x: "100%" }}
          animate={{ x: 0 }}
          exit={{ x: "100%" }}
          transition={{ type: "spring", damping: 30, stiffness: 350 }}
          className="relative w-full max-w-[480px] bg-card border-l border-border overflow-y-auto"
          style={{ boxShadow: "var(--card-shadow-hover)" }}
        >
          {/* Header */}
          <div className="sticky top-0 z-10 border-b border-border bg-card px-4" style={{ paddingBlock: 'var(--density-card-py)' }}>
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <h2 className="text-sm font-semibold text-foreground leading-snug truncate">{item.pageTitle}</h2>
                <div className="flex items-center gap-2 mt-1">
                  <span className="text-2xs text-text-secondary bg-surface-subtle rounded px-1.5 py-0.5">{item.space}</span>
                  <span className="text-2xs font-mono text-muted-foreground">{item.repo}</span>
                </div>
              </div>
              <button
                onClick={onClose}
                className="flex h-6 w-6 shrink-0 items-center justify-center rounded text-muted-foreground hover:bg-muted hover:text-foreground transition-colors"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          <div className="px-4 space-y-4" style={{ paddingBlock: 'var(--density-card-py)' }}>
            {/* Why stale */}
            {item.staleDays > 0 && (
              <div className="rounded-lg border border-destructive/15 bg-destructive/5 px-3" style={{ paddingBlock: 'var(--density-card-py)' }}>
                <div className="flex items-center gap-2 mb-1">
                  <Clock className="h-3.5 w-3.5 text-destructive" />
                  <span className="text-xs font-semibold text-destructive">
                    {item.staleDays} days behind code
                  </span>
                </div>
                <p className="text-2xs text-text-secondary leading-relaxed">
                  Code in <span className="font-mono font-medium text-foreground">{item.repo}</span> was updated on {formatDate(item.lastCodeChange)}, 
                  but the documentation was last touched on {formatDate(item.lastDocUpdate)}.
                  {item.commits.length > 0 && (
                    <> {item.commits.length} commit{item.commits.length > 1 ? "s" : ""} affected {totalFiles} file{totalFiles > 1 ? "s" : ""}.</>
                  )}
                </p>
              </div>
            )}

            {item.staleDays === 0 && (
              <div className="rounded-lg border border-success/15 bg-success/5 px-3" style={{ paddingBlock: 'var(--density-card-py)' }}>
                <span className="text-xs font-medium text-success">Documentation is up to date.</span>
              </div>
            )}

            {/* Quick stats */}
            <div className="grid grid-cols-3 gap-2">
              <StatBlock label="Drift" value={item.staleDays === 0 ? "—" : `${item.staleDays}d`} />
              <StatBlock label="Commits" value={`${item.commits.length}`} />
              <StatBlock label="Files" value={`${totalFiles}`} />
            </div>

            {/* Actions */}
            <div className="flex gap-2">
              <a
                href={`${item.confluenceUrl}#action=edit`}
                target="_blank"
                rel="noopener noreferrer"
                className="flex-1 flex items-center justify-center gap-2 rounded-lg bg-accent px-3 text-xs font-medium text-accent-foreground hover:brightness-110 transition-all"
                style={{ paddingBlock: 'var(--density-nav-py)' }}
              >
                <Pencil className="h-3.5 w-3.5" />
                Update doc
              </a>
              <a
                href={item.confluenceUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="flex items-center justify-center gap-1.5 rounded-lg border border-border px-3 text-xs font-medium text-foreground hover:bg-muted transition-colors"
                style={{ paddingBlock: 'var(--density-nav-py)' }}
              >
                <ExternalLink className="h-3.5 w-3.5" />
                View
              </a>
            </div>

            {/* Commits */}
            {item.commits.length > 0 && (
              <div>
                <h3 className="text-2xs font-medium text-text-secondary uppercase tracking-wider mb-2.5">
                  What changed
                </h3>
                <div className="space-y-2">
                  {item.commits.map((commit) => (
                    <div
                      key={commit.sha}
                      className="rounded-lg border border-border px-3 transition-shadow duration-150 hover:shadow-sm"
                      style={{ paddingBlock: 'var(--density-card-py)' }}
                    >
                      {/* Commit header */}
                      <div className="flex items-start justify-between gap-2 mb-2">
                        <a
                          href={commit.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-xs font-medium text-foreground hover:text-accent transition-colors leading-snug"
                        >
                          {commit.message}
                        </a>
                        <a
                          href={commit.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="shrink-0 flex items-center gap-1 rounded bg-surface-subtle px-1.5 py-0.5 text-2xs font-mono text-muted-foreground hover:text-foreground transition-colors"
                        >
                          <GitCommit className="h-2.5 w-2.5" />
                          {commit.sha}
                        </a>
                      </div>

                      {/* Meta */}
                      <div className="flex items-center gap-3 text-2xs text-muted-foreground mb-2">
                        <span className="flex items-center gap-1">
                          <User className="h-2.5 w-2.5" />
                          {commit.author}
                        </span>
                        <span>{formatRelative(commit.date)}</span>
                      </div>

                      {/* Files */}
                      <div className="flex items-start gap-1.5">
                        <FolderOpen className="h-2.5 w-2.5 text-muted-foreground/50 mt-0.5 shrink-0" />
                        <div className="space-y-px">
                          {commit.filesChanged.map((file) => (
                            <div key={file} className="text-2xs font-mono text-muted-foreground leading-relaxed">
                              {file}
                            </div>
                          ))}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </motion.div>
      </div>
    </AnimatePresence>
  );
}

function StatBlock({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-lg border border-border px-2.5" style={{ paddingBlock: 'var(--density-nav-py)' }}>
      <div className="text-sm font-semibold text-foreground tabular-nums">{value}</div>
      <div className="text-2xs text-text-tertiary mt-0.5">{label}</div>
    </div>
  );
}

function formatDate(dateStr: string): string {
  return new Date(dateStr).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
}

function formatRelative(dateStr: string): string {
  const now = new Date("2026-03-24");
  const date = new Date(dateStr);
  const diffDays = Math.floor((now.getTime() - date.getTime()) / (1000 * 60 * 60 * 24));
  if (diffDays === 0) return "Today";
  if (diffDays === 1) return "Yesterday";
  if (diffDays < 7) return `${diffDays}d ago`;
  if (diffDays < 30) return `${Math.floor(diffDays / 7)}w ago`;
  return formatDate(dateStr);
}
