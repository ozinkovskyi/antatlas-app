import { X, ExternalLink, GitCommit, FileText, User } from "lucide-react";
import { motion, AnimatePresence } from "framer-motion";
import type { FreshnessItem } from "@/data/types";

interface DetailPanelProps {
  item: FreshnessItem;
  onClose: () => void;
}

export default function DetailPanel({ item, onClose }: DetailPanelProps) {
  return (
    <AnimatePresence>
      <div className="fixed inset-0 z-50 flex justify-end">
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          className="absolute inset-0 bg-foreground/10"
          onClick={onClose}
        />
        <motion.div
          initial={{ x: "100%" }}
          animate={{ x: 0 }}
          exit={{ x: "100%" }}
          transition={{ type: "spring", damping: 30, stiffness: 300 }}
          className="relative w-full max-w-[520px] bg-card border-l border-border overflow-y-auto"
        >
          <div className="sticky top-0 z-10 flex items-center justify-between border-b border-border bg-card px-5 py-3">
            <h2 className="text-sm font-semibold text-foreground truncate pr-4">{item.pageTitle}</h2>
            <button
              onClick={onClose}
              className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground transition-colors"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="p-5 space-y-5">
            {/* Status overview */}
            <div className="grid grid-cols-2 gap-3">
              <InfoBlock label="Space" value={item.space} />
              <InfoBlock label="Stale by" value={item.staleDays === 0 ? "Up to date" : `${item.staleDays} days`} />
              <InfoBlock label="Last code change" value={formatDate(item.lastCodeChange)} />
              <InfoBlock label="Last doc update" value={formatDate(item.lastDocUpdate)} />
            </div>

            {/* Action */}
            <a
              href={item.confluenceUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="flex items-center justify-center gap-2 rounded-md bg-primary px-4 py-2.5 text-sm font-medium text-primary-foreground hover:opacity-90 transition-opacity active:scale-[0.98]"
            >
              <FileText className="h-4 w-4" />
              Open in Confluence
              <ExternalLink className="h-3 w-3" />
            </a>

            {/* Commits that caused staleness */}
            {item.commits.length > 0 && (
              <div>
                <h3 className="text-xs font-medium text-muted-foreground uppercase tracking-wider mb-3">
                  Commits causing staleness ({item.commits.length})
                </h3>
                <div className="space-y-3">
                  {item.commits.map((commit) => (
                    <div key={commit.sha} className="rounded-lg border border-border p-3">
                      <div className="flex items-start justify-between gap-2 mb-2">
                        <a
                          href={commit.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-sm font-medium text-foreground hover:text-primary transition-colors leading-snug"
                        >
                          {commit.message}
                        </a>
                        <a
                          href={commit.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="shrink-0 flex items-center gap-1 rounded bg-muted px-1.5 py-0.5 text-xs font-mono text-muted-foreground hover:text-foreground transition-colors"
                        >
                          <GitCommit className="h-3 w-3" />
                          {commit.sha}
                        </a>
                      </div>

                      <div className="flex items-center gap-3 text-xs text-muted-foreground mb-2">
                        <span className="flex items-center gap-1">
                          <User className="h-3 w-3" />
                          {commit.author}
                        </span>
                        <span>{formatDate(commit.date)}</span>
                      </div>

                      <div className="space-y-0.5">
                        {commit.filesChanged.map((file) => (
                          <div key={file} className="text-xs font-mono text-muted-foreground truncate">
                            {file}
                          </div>
                        ))}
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

function InfoBlock({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-md border border-border p-2.5">
      <div className="text-[10px] font-medium text-muted-foreground uppercase tracking-wider mb-0.5">{label}</div>
      <div className="text-sm font-medium text-foreground">{value}</div>
    </div>
  );
}

function formatDate(dateStr: string): string {
  return new Date(dateStr).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
}
