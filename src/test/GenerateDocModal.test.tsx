import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import GenerateDocModal from "../components/dashboard/GenerateDocModal";

// GenerateDocModal was extracted from FreshnessPage during the Option D
// refactor so both Freshness and Undocumented invoke the same flow.
// Direct tests pin the submit pipeline + error branches that were
// previously only exercised via the FreshnessPage's tab toggle.

const mockUseConfluenceSpaces = vi.fn();
const mockMutateAsync = vi.fn();
const mockToast = vi.fn();
const mockInvalidateQueries = vi.fn();

vi.mock("@/hooks/useDocs", async () => {
  const actual = await vi.importActual<typeof import("@/hooks/useDocs")>("@/hooks/useDocs");
  return {
    ...actual,
    useConfluenceSpaces: () => mockUseConfluenceSpaces(),
    useGenerateDocs: () => ({
      mutate: vi.fn(),
      mutateAsync: mockMutateAsync,
      isPending: false,
    }),
  };
});

vi.mock("@/hooks/use-toast", () => ({
  useToast: () => ({ toast: mockToast }),
}));

vi.mock("@tanstack/react-query", async () => {
  const actual = await vi.importActual<typeof import("@tanstack/react-query")>(
    "@tanstack/react-query",
  );
  return {
    ...actual,
    useQueryClient: () => ({ invalidateQueries: mockInvalidateQueries }),
  };
});

const baseSpaces = [
  { id: "spc-1", key: "API", name: "API Reference" },
  { id: "spc-2", key: "ENG", name: "Engineering Wiki" },
];

function renderModal(onClose: () => void = vi.fn()) {
  return render(
    <GenerateDocModal
      serviceNodeId="node-1"
      repoName="payments-service"
      onClose={onClose}
    />,
  );
}

describe("GenerateDocModal", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockUseConfluenceSpaces.mockReturnValue({ data: baseSpaces, isLoading: false });
    mockMutateAsync.mockResolvedValue({ ok: true });
  });

  describe("rendering", () => {
    it("renders the modal heading + scoped repo name in the subtitle", () => {
      renderModal();
      expect(
        screen.getByRole("heading", { level: 2, name: /Generate documentation/i }),
      ).toBeInTheDocument();
      // Repo name is scoped into the subtitle so the user sees what they're acting on.
      expect(screen.getByText(/payments-service/)).toBeInTheDocument();
    });

    it("renders one <option> per Confluence space", () => {
      renderModal();
      const select = screen.getByRole("combobox");
      const opts = Array.from(select.querySelectorAll("option"));
      expect(opts).toHaveLength(2);
      expect(opts[0]!.textContent).toMatch(/API Reference/);
      expect(opts[1]!.textContent).toMatch(/Engineering Wiki/);
    });

    it("shows the loading skeleton while spaces are fetching", () => {
      mockUseConfluenceSpaces.mockReturnValue({ data: undefined, isLoading: true });
      renderModal();
      expect(screen.getByText(/Loading…/)).toBeInTheDocument();
      // Submit must be disabled while loading — no half-formed state.
      expect(screen.getByRole("button", { name: /Generate$/i })).toBeDisabled();
    });

    it("renders the empty-state error when no Confluence spaces exist", () => {
      mockUseConfluenceSpaces.mockReturnValue({ data: [], isLoading: false });
      renderModal();
      expect(
        screen.getByText(/No Confluence spaces found\. Sync Confluence first\./i),
      ).toBeInTheDocument();
      expect(screen.getByRole("button", { name: /Generate$/i })).toBeDisabled();
    });
  });

  describe("submit happy path", () => {
    it("submits with the first space by default (no manual selection)", async () => {
      renderModal();
      fireEvent.click(screen.getByRole("button", { name: /Generate$/i }));
      await waitFor(() => {
        expect(mockMutateAsync).toHaveBeenCalledWith({
          spaceId: "spc-1",
          serviceNodeIds: ["node-1"],
        });
      });
    });

    it("respects an explicit space pick", async () => {
      renderModal();
      fireEvent.change(screen.getByRole("combobox"), { target: { value: "spc-2" } });
      fireEvent.click(screen.getByRole("button", { name: /Generate$/i }));
      await waitFor(() => {
        expect(mockMutateAsync).toHaveBeenCalledWith({
          spaceId: "spc-2",
          serviceNodeIds: ["node-1"],
        });
      });
    });

    it("invalidates docs + freshness queries on success so caller surfaces refresh", async () => {
      renderModal();
      fireEvent.click(screen.getByRole("button", { name: /Generate$/i }));
      await waitFor(() => {
        expect(mockInvalidateQueries).toHaveBeenCalledWith({ queryKey: ["docs"] });
      });
      // Both freshness sub-keys are invalidated so a generation kicked off
      // here surfaces in BOTH the Undocumented page (row drops) and the
      // Freshness page (new draft appears).
      expect(mockInvalidateQueries).toHaveBeenCalledWith({
        queryKey: ["freshness", "undocumented"],
      });
      expect(mockInvalidateQueries).toHaveBeenCalledWith({
        queryKey: ["freshness", "pages"],
      });
    });

    it("toasts a success message naming the repo and closes the modal", async () => {
      const onClose = vi.fn();
      renderModal(onClose);
      fireEvent.click(screen.getByRole("button", { name: /Generate$/i }));
      await waitFor(() => {
        expect(mockToast).toHaveBeenCalledWith(
          expect.objectContaining({
            title: "Generation started",
            description: expect.stringContaining("payments-service"),
          }),
        );
      });
      expect(onClose).toHaveBeenCalled();
    });
  });

  describe("submit error branches", () => {
    it("409 → 'Generation already in progress' toast (caller doesn't see a generic failure)", async () => {
      const onClose = vi.fn();
      mockMutateAsync.mockRejectedValueOnce(Object.assign(new Error("conflict"), { status: 409 }));
      renderModal(onClose);
      fireEvent.click(screen.getByRole("button", { name: /Generate$/i }));
      await waitFor(() => {
        expect(mockToast).toHaveBeenCalledWith(
          expect.objectContaining({
            title: "Generation already in progress",
            variant: "destructive",
          }),
        );
      });
      // Modal still closes on 409 — operator can re-open after current job finishes.
      expect(onClose).toHaveBeenCalled();
    });

    it("400 with 'write' in the message → 'Confluence write access required' toast (Reconnect prompt)", async () => {
      mockMutateAsync.mockRejectedValueOnce(
        Object.assign(new Error("write permission denied"), { status: 400 }),
      );
      renderModal();
      fireEvent.click(screen.getByRole("button", { name: /Generate$/i }));
      await waitFor(() => {
        expect(mockToast).toHaveBeenCalledWith(
          expect.objectContaining({
            title: "Confluence write access required",
            description: expect.stringContaining("Reconnect Confluence"),
            variant: "destructive",
          }),
        );
      });
    });

    it("400 WITHOUT 'write' falls through to the generic failure toast (not the misleading reconnect prompt)", async () => {
      mockMutateAsync.mockRejectedValueOnce(
        Object.assign(new Error("malformed payload"), { status: 400 }),
      );
      renderModal();
      fireEvent.click(screen.getByRole("button", { name: /Generate$/i }));
      await waitFor(() => {
        expect(mockToast).toHaveBeenCalledWith(
          expect.objectContaining({
            title: "Failed to start generation",
            description: "malformed payload",
          }),
        );
      });
    });

    it("non-status error → generic 'Failed to start generation' with the error message", async () => {
      mockMutateAsync.mockRejectedValueOnce(new Error("network down"));
      renderModal();
      fireEvent.click(screen.getByRole("button", { name: /Generate$/i }));
      await waitFor(() => {
        expect(mockToast).toHaveBeenCalledWith(
          expect.objectContaining({
            title: "Failed to start generation",
            description: "network down",
            variant: "destructive",
          }),
        );
      });
    });

    it("error without a message falls back to 'Unknown error'", async () => {
      mockMutateAsync.mockRejectedValueOnce({});
      renderModal();
      fireEvent.click(screen.getByRole("button", { name: /Generate$/i }));
      await waitFor(() => {
        expect(mockToast).toHaveBeenCalledWith(
          expect.objectContaining({
            title: "Failed to start generation",
            description: "Unknown error",
          }),
        );
      });
    });
  });

  describe("close handling", () => {
    it("Cancel button calls onClose without mutating", () => {
      const onClose = vi.fn();
      renderModal(onClose);
      fireEvent.click(screen.getByRole("button", { name: /Cancel/i }));
      expect(onClose).toHaveBeenCalled();
      expect(mockMutateAsync).not.toHaveBeenCalled();
    });

    it("clicking the backdrop closes the modal (the click target lives behind the panel)", () => {
      const onClose = vi.fn();
      const { container } = renderModal(onClose);
      // Backdrop is the absolute-positioned bg-black/60 div.
      const backdrop = container.querySelector(".bg-black\\/60");
      expect(backdrop).not.toBeNull();
      fireEvent.click(backdrop!);
      expect(onClose).toHaveBeenCalled();
    });
  });
});
