import { useState } from "react";
import { Check, X, Clock, Pencil, ExternalLink, Sparkles, AlertTriangle, Link2, Undo2 } from "lucide-react";
import {
  isWeakSignal,
  type MatchEvidence,
  type MatchSignal,
  type MatchStatus,
  type SignalType,
  type FreshnessState,
  type MatchTarget,
} from "@/data/types";

const TRUSTED_STATUSES: ReadonlyArray<MatchStatus> = ["auto_linked", "confirmed"];

const STATUS_HEADLINE: Record<MatchStatus, string> = {
  auto_linked: "Linked because:",
  confirmed: "Linked because:",
  needs_review: "Needs review because:",
  rejected: "Not linked because:",
  deferred: "Review deferred because:",
  unmapped: "Unmapped because:",
};

const STATUS_TONE: Record<MatchStatus, { border: string; bg: string; text: string; icon: string }> = {
  auto_linked: { border: "border-success/15", bg: "bg-success/5", text: "text-success", icon: "text-success" },
  confirmed: { border: "border-success/15", bg: "bg-success/5", text: "text-success", icon: "text-success" },
  needs_review: { border: "border-warning/15", bg: "bg-warning/5", text: "text-warning-foreground", icon: "text-warning-foreground" },
  rejected: { border: "border-destructive/15", bg: "bg-destructive/5", text: "text-destructive", icon: "text-destructive" },
  deferred: { border: "border-border", bg: "bg-surface-subtle", text: "text-muted-foreground", icon: "text-muted-foreground" },
  unmapped: { border: "border-border", bg: "bg-surface-subtle", text: "text-muted-foreground", icon: "text-muted-foreground" },
};

// Exhaustive: TypeScript fails compile if a SignalType variant is missing here.
const SIGNAL_LABEL: Record<SignalType, string> = {
  repo_name: "Repo name in doc",
  repo_url: "GitHub URL in doc",
  service_name: "Service name in doc",
  spec_endpoint: "Spec endpoint in doc",
  spec_schema: "Spec schema in doc",
  operation_id: "Spec operation in doc",
  codeowners: "CODEOWNERS match",
  file_path: "File path in doc",
  package_name: "Package name in doc",
  doc_link: "Doc cross-link",
  manual_override: "Manual override",
  system_generated: "System-generated link",
  llm_semantic_support: "LLM semantic guess",
};

const FRESHNESS_TONE: Record<FreshnessState, { label: string; cls: string }> = {
  fresh: { label: "Fresh", cls: "text-success bg-success/10" },
  drifting: { label: "Drifting", cls: "text-warning-foreground bg-warning/10" },
  stale: { label: "Stale", cls: "text-destructive bg-destructive/10" },
  unknown: { label: "Unknown", cls: "text-muted-foreground bg-surface-subtle" },
};

function isTrusted(status: MatchStatus) {
  return TRUSTED_STATUSES.includes(status);
}

function isLLM(type: SignalType) {
  return isWeakSignal(type);
}

interface ReviewHandlers {
  onApprove?: (matchId: string) => void;
  onReject?: (matchId: string) => void;
  onDefer?: (matchId: string) => void;
  onEdit?: (matchId: string, target: Pick<MatchTarget, "kind" | "id">) => void;
  // Mirror of the row-level Restore button so a reviewer who opens the drawer
  // on an archived row isn't stranded — they can pull it back into the queue
  // without closing the drawer first.
  onRestore?: (matchId: string) => void;
  // Drawer-only "Re-open for review" path on confirmed matches. There is
  // intentionally no row button — confirmed is otherwise HUMAN_LOCKED, and the
  // drawer's audit context (signals, target, freshness) is the right place to
  // think before reopening a finalized decision.
  onUnconfirm?: (matchId: string) => void;
}

interface Props extends ReviewHandlers {
  evidence: MatchEvidence;
  pending?: boolean;
  // S2.4-extension — when true, hide every write affordance (Approve / Reject /
  // Defer / Edit / Restore / Re-open). Evidence, signals, freshness, and target
  // stay visible so the drawer remains a useful read-only audit surface.
  isViewer?: boolean;
}

export default function MatchEvidencePanel({
  evidence,
  pending = false,
  isViewer = false,
  onApprove,
  onReject,
  onDefer,
  onEdit,
  onRestore,
  onUnconfirm,
}: Props) {
  const { status, target, signals, freshness, matchId } = evidence;
  const tone = STATUS_TONE[status];
  const headline = STATUS_HEADLINE[status];

  const strongSignals = signals.filter((s) => !isLLM(s.type));
  const llmSignals = signals.filter((s) => isLLM(s.type));
  const showFreshness = freshness != null && isTrusted(status);
  // Drawer/row parity. Reviewable statuses surface Approve/Reject/Defer/Edit
  // (Approve is hidden for `unmapped` — without a target there's nothing to
  // approve; the reviewer Assigns via Edit instead). `confirmed` is terminal
  // for row buttons but exposes a drawer-only "Re-open for review" CTA below.
  // `rejected`/`deferred` get a Restore CTA so reviewers acting from the
  // drawer aren't stuck on an archived row.
  const showReviewActions =
    !isViewer && (status === "needs_review" || status === "auto_linked" || status === "unmapped");
  const showApprove = status === "needs_review" || status === "auto_linked";
  const showRestore = !isViewer && (status === "rejected" || status === "deferred");
  const showUnconfirm = !isViewer && status === "confirmed";

  return (
    <section
      data-testid="match-evidence-panel"
      data-match-status={status}
      className="space-y-4"
    >
      <header
        data-testid="match-status-banner"
        className={`rounded-lg border ${tone.border} ${tone.bg} px-3 py-2`}
      >
        <div className="flex items-center gap-2">
          <StatusIcon status={status} className={`h-3.5 w-3.5 ${tone.icon}`} />
          <span className={`text-xs font-semibold ${tone.text}`}>{headline}</span>
        </div>
        {target ? (
          <p className="mt-1 text-2xs text-text-secondary leading-relaxed">
            {summarize(status, target, strongSignals, llmSignals.length)}
          </p>
        ) : (
          <p className="mt-1 text-2xs text-text-secondary leading-relaxed">
            No repo, spec, or service could be matched from the doc's content.
          </p>
        )}
      </header>

      {target && (
        <div data-testid="match-target" className="rounded-lg border border-border px-3 py-2">
          <div className="text-2xs uppercase tracking-wider text-text-tertiary">
            Linked {target.kind}
          </div>
          <div className="mt-1 flex items-center gap-2">
            <Link2 className="h-3 w-3 text-muted-foreground" />
            <span className="text-xs font-mono text-foreground">{target.name}</span>
            {target.url && (
              <a
                href={target.url}
                target="_blank"
                rel="noopener noreferrer"
                className="ml-auto text-muted-foreground hover:text-foreground"
                aria-label="Open target"
              >
                <ExternalLink className="h-3 w-3" />
              </a>
            )}
          </div>
        </div>
      )}

      {showFreshness && freshness && (
        <div data-testid="match-freshness" className="flex items-center gap-2 text-2xs">
          <span className={`rounded px-1.5 py-0.5 font-medium ${FRESHNESS_TONE[freshness.state].cls}`}>
            {FRESHNESS_TONE[freshness.state].label}
          </span>
          {freshness.reason && (
            <span className="text-text-secondary">{freshness.reason}</span>
          )}
        </div>
      )}

      {!showFreshness && (
        <p
          data-testid="match-freshness-hidden"
          className="text-2xs text-muted-foreground italic"
        >
          Freshness is shown only after this match is linked.
        </p>
      )}

      {strongSignals.length > 0 && (
        <div data-testid="evidence-strong" className="space-y-2">
          <h3 className="text-2xs uppercase tracking-wider text-text-tertiary">
            Evidence
          </h3>
          {strongSignals.map((signal, i) => (
            <SignalRow key={`strong-${i}`} signal={signal} />
          ))}
        </div>
      )}

      {llmSignals.length > 0 && (
        <div data-testid="evidence-llm" className="space-y-2">
          <h3 className="text-2xs uppercase tracking-wider text-text-tertiary flex items-center gap-1">
            <Sparkles className="h-2.5 w-2.5" />
            Weak semantic support
          </h3>
          <p className="text-2xs text-muted-foreground italic">
            LLM-suggested signals are advisory only and never used as proof on their own.
          </p>
          {llmSignals.map((signal, i) => (
            <SignalRow key={`llm-${i}`} signal={signal} muted />
          ))}
        </div>
      )}

      {showReviewActions && (
        <div data-testid="review-actions" className="flex flex-wrap gap-2 pt-2 border-t border-border">
          {showApprove && (
            <ActionButton
              data-testid="action-approve"
              variant="primary"
              disabled={pending}
              onClick={() => onApprove?.(matchId)}
            >
              <Check className="h-3 w-3" /> Approve link
            </ActionButton>
          )}
          <ActionButton
            data-testid="action-reject"
            variant="destructive"
            disabled={pending}
            onClick={() => onReject?.(matchId)}
          >
            <X className="h-3 w-3" /> Reject
          </ActionButton>
          <ActionButton
            data-testid="action-defer"
            variant="muted"
            disabled={pending}
            onClick={() => onDefer?.(matchId)}
          >
            <Clock className="h-3 w-3" /> Defer
          </ActionButton>
          {onEdit && (
            <EditButton
              disabled={pending}
              currentTarget={target}
              onSubmit={(t) => onEdit(matchId, t)}
              // Unmapped rows have no target yet — the same picker is the
              // Assign affordance. Auto-open it so an unmapped reviewer doesn't
              // have to hunt for the button.
              autoOpen={status === "unmapped"}
              label={status === "unmapped" ? "Assign target" : "Edit target"}
            />
          )}
        </div>
      )}

      {showRestore && (
        <div
          data-testid="review-actions-restore"
          className="flex flex-wrap gap-2 pt-2 border-t border-border"
        >
          <ActionButton
            data-testid="action-restore"
            variant="primary"
            disabled={pending}
            onClick={() => onRestore?.(matchId)}
          >
            <Undo2 className="h-3 w-3" /> Restore
          </ActionButton>
        </div>
      )}

      {showUnconfirm && (
        <div
          data-testid="review-actions-unconfirm"
          className="flex flex-wrap gap-2 pt-2 border-t border-border"
        >
          <p className="w-full text-2xs text-muted-foreground">
            This link was approved. Re-opening sends it back to the review queue —
            the audit log records who reopened it and when. Use Edit target to
            fix the linked target without round-tripping through Re-open.
          </p>
          {onEdit && (
            <EditButton
              disabled={pending}
              currentTarget={target}
              onSubmit={(t) => onEdit(matchId, t)}
              label="Edit target"
            />
          )}
          <ActionButton
            data-testid="action-unconfirm"
            variant="muted"
            disabled={pending}
            onClick={() => onUnconfirm?.(matchId)}
          >
            <Undo2 className="h-3 w-3" /> Re-open for review
          </ActionButton>
        </div>
      )}
    </section>
  );
}

function summarize(
  status: MatchStatus,
  target: MatchTarget,
  strong: MatchSignal[],
  llmCount: number,
): string {
  if (status === "unmapped") {
    return `No matching ${target.kind} could be found from the doc's content.`;
  }
  if (status === "rejected") {
    return `A reviewer confirmed this doc does not describe ${target.name}.`;
  }
  if (status === "deferred") {
    return `Review of ${target.name} was deferred — freshness is paused.`;
  }
  if (strong.length === 0 && llmCount > 0) {
    return `The doc was tentatively linked to ${target.name} from semantic similarity alone — please verify.`;
  }
  const labels = strong.slice(0, 2).map((s) => SIGNAL_LABEL[s.type].toLowerCase());
  const joined = labels.length === 1 ? labels[0] : `${labels[0]} and ${labels[1]}`;
  return `The doc points to ${target.name} via ${joined}.`;
}

function StatusIcon({ status, className }: { status: MatchStatus; className: string }) {
  if (status === "auto_linked" || status === "confirmed") return <Check className={className} />;
  if (status === "needs_review") return <AlertTriangle className={className} />;
  if (status === "rejected") return <X className={className} />;
  if (status === "deferred") return <Clock className={className} />;
  return <Link2 className={className} />;
}

function SignalRow({ signal, muted = false }: { signal: MatchSignal; muted?: boolean }) {
  return (
    <div
      data-testid="signal-row"
      data-signal-type={signal.type}
      className={`rounded border border-border px-2.5 py-2 ${muted ? "opacity-70" : ""}`}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="text-2xs font-medium text-foreground">{SIGNAL_LABEL[signal.type]}</span>
        <span className="text-2xs text-muted-foreground">
          {muted ? "advisory" : strengthLabel(signal.weight)}
        </span>
      </div>
      {signal.evidenceText && (
        <p className="mt-1 text-2xs text-text-secondary font-mono break-all">
          {signal.evidenceText}
        </p>
      )}
      {signal.evidenceLocation && (
        <p className="mt-0.5 text-2xs text-text-tertiary">{signal.evidenceLocation}</p>
      )}
    </div>
  );
}

function strengthLabel(weight: number): string {
  if (weight >= 0.9) return "strong";
  if (weight >= 0.6) return "medium";
  return "weak";
}

function ActionButton({
  children,
  variant,
  ...rest
}: {
  children: React.ReactNode;
  variant: "primary" | "destructive" | "muted";
} & React.ButtonHTMLAttributes<HTMLButtonElement>) {
  const cls =
    variant === "primary"
      ? "bg-accent text-accent-foreground hover:brightness-110"
      : variant === "destructive"
      ? "border border-destructive/30 text-destructive hover:bg-destructive/10"
      : "border border-border text-foreground hover:bg-muted";
  return (
    <button
      {...rest}
      className={`flex items-center gap-1.5 rounded px-2.5 py-1.5 text-2xs font-medium transition-all disabled:opacity-40 ${cls}`}
    >
      {children}
    </button>
  );
}

function EditButton({
  currentTarget,
  onSubmit,
  disabled,
  autoOpen = false,
  label = "Edit target",
}: {
  currentTarget: MatchTarget | null;
  onSubmit: (target: Pick<MatchTarget, "kind" | "id">) => void;
  disabled?: boolean;
  autoOpen?: boolean;
  label?: string;
}) {
  const [editing, setEditing] = useState(autoOpen);
  // Unmapped rows have no current target — default the form to "repo" with an
  // empty id so the reviewer types the assignment fresh.
  const [kind, setKind] = useState<MatchTarget["kind"]>(currentTarget?.kind ?? "repo");
  const [id, setId] = useState(currentTarget?.id ?? "");

  if (!editing) {
    return (
      <ActionButton
        data-testid="action-edit"
        variant="muted"
        disabled={disabled}
        onClick={() => setEditing(true)}
      >
        <Pencil className="h-3 w-3" /> {label}
      </ActionButton>
    );
  }

  return (
    <form
      data-testid="edit-form"
      className="flex flex-wrap items-center gap-2 w-full"
      onSubmit={(e) => {
        e.preventDefault();
        onSubmit({ kind, id });
        setEditing(false);
      }}
    >
      <select
        data-testid="edit-kind"
        value={kind}
        onChange={(e) => setKind(e.target.value as MatchTarget["kind"])}
        className="rounded border border-border bg-card px-2 py-1 text-2xs"
      >
        <option value="repo">repo</option>
        <option value="spec">spec</option>
        <option value="service">service</option>
      </select>
      <input
        data-testid="edit-id"
        value={id}
        onChange={(e) => setId(e.target.value)}
        className="flex-1 min-w-[120px] rounded border border-border bg-card px-2 py-1 text-2xs"
        placeholder="target id"
      />
      <ActionButton variant="primary" type="submit" disabled={disabled}>
        Save
      </ActionButton>
      <ActionButton variant="muted" type="button" onClick={() => setEditing(false)}>
        Cancel
      </ActionButton>
    </form>
  );
}
