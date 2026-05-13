import { describe, it, expect } from "vitest";
import {
  ALLOWED_TAGS,
  sanitizeAllowList,
  storageFormatDiff,
  tokenizeStorageFormat,
} from "@/lib/storageFormatDiff";

describe("tokenizeStorageFormat (E2)", () => {
  it("splits on </p> boundaries", () => {
    const blocks = tokenizeStorageFormat("<p>one</p><p>two</p><p>three</p>");
    expect(blocks).toEqual(["<p>one</p>", "<p>two</p>", "<p>three</p>"]);
  });

  it("splits on heading + list + table-row boundaries", () => {
    const xhtml = "<h2>Heading</h2><p>intro</p><ul><li>item</li></ul><table><tr><td>cell</td></tr></table>";
    const blocks = tokenizeStorageFormat(xhtml);
    expect(blocks.some((b) => b.startsWith("<h2>"))).toBe(true);
    expect(blocks.some((b) => b.startsWith("<p>"))).toBe(true);
    expect(blocks.some((b) => b.includes("<li>"))).toBe(true);
    expect(blocks.some((b) => b.includes("<tr>"))).toBe(true);
  });

  it("returns an empty array for empty input", () => {
    expect(tokenizeStorageFormat("")).toEqual([]);
    expect(tokenizeStorageFormat("   ")).toEqual([]);
  });

  it("preserves content with no recognized boundary as a single block", () => {
    expect(tokenizeStorageFormat("just text")).toEqual(["just text"]);
  });
});

describe("sanitizeAllowList (E2)", () => {
  // E2 trust verify: the sanitizer is allow-list, not deny-list. Anything
  // not on the list gets its angle brackets stripped, including unknown
  // and dangerous tags.
  it("preserves allow-listed tags + drops their attributes", () => {
    expect(sanitizeAllowList('<p class="x" id="y">hi</p>')).toBe("<p>hi</p>");
  });

  it("strips a <script> tag (deny-by-default)", () => {
    expect(sanitizeAllowList("<p>hi<script>alert(1)</script></p>")).toBe("<p>hialert(1)</p>");
  });

  it("strips event-handler attributes from allowed tags", () => {
    expect(sanitizeAllowList('<p onclick="alert(1)">hi</p>')).toBe("<p>hi</p>");
  });

  it("strips Confluence macros (<ac:structured-macro>) but keeps their inner text", () => {
    const html = '<p>before<ac:structured-macro ac:name="jira">JIRA-123</ac:structured-macro>after</p>';
    expect(sanitizeAllowList(html)).toBe("<p>beforeJIRA-123after</p>");
  });

  it("strips ri: resource references", () => {
    const html = '<p>see <ri:url ri:value="https://x.com" /> for details</p>';
    expect(sanitizeAllowList(html)).toBe("<p>see  for details</p>");
  });

  it("strips an <iframe> tag (XSS guard)", () => {
    expect(sanitizeAllowList("<p>hi<iframe src='evil'></iframe></p>")).toBe("<p>hi</p>");
  });

  it("strips javascript: in href even on allowed-but-href-stripped anchors", () => {
    // <a> is NOT allow-listed, so the tag is removed entirely.
    expect(sanitizeAllowList('<p><a href="javascript:alert(1)">click</a></p>')).toBe("<p>click</p>");
  });

  it("normalizes <br/> to <br />", () => {
    expect(sanitizeAllowList("line1<br/>line2")).toBe("line1<br />line2");
  });

  it("preserves the documented set of allow-listed tags", () => {
    const expected = [
      "p",
      "h1",
      "h2",
      "h3",
      "h4",
      "ul",
      "ol",
      "li",
      "code",
      "pre",
      "table",
      "thead",
      "tbody",
      "tr",
      "th",
      "td",
      "strong",
      "em",
      "br",
    ];
    for (const tag of expected) {
      expect(ALLOWED_TAGS.has(tag)).toBe(true);
    }
  });

  it("does NOT allow-list <a>, <img>, <video>, <object>, <embed>, <form>, <input>, <button>, <style>", () => {
    for (const banned of ["a", "img", "video", "object", "embed", "form", "input", "button", "style"]) {
      expect(ALLOWED_TAGS.has(banned)).toBe(false);
    }
  });
});

describe("storageFormatDiff — diff behavior (E2)", () => {
  it("returns all-unchanged blocks when before === after", () => {
    const xhtml = "<p>one</p><p>two</p>";
    const diff = storageFormatDiff(xhtml, xhtml);
    expect(diff).toHaveLength(2);
    expect(diff.every((d) => d.kind === "unchanged")).toBe(true);
  });

  it("marks a new paragraph as `added`", () => {
    const before = "<p>one</p><p>two</p>";
    const after = "<p>one</p><p>two</p><p>three</p>";
    const diff = storageFormatDiff(before, after);
    expect(diff).toHaveLength(3);
    expect(diff[2]!.kind).toBe("added");
    expect(diff[2]!.beforeHtml).toBeNull();
    expect(diff[2]!.afterHtml).toBe("<p>three</p>");
  });

  it("marks a removed paragraph as `removed`", () => {
    const before = "<p>one</p><p>two</p><p>three</p>";
    const after = "<p>one</p><p>two</p>";
    const diff = storageFormatDiff(before, after);
    expect(diff).toHaveLength(3);
    expect(diff[2]!.kind).toBe("removed");
    expect(diff[2]!.afterHtml).toBeNull();
  });

  it("merges adjacent remove+add into a single `modified` row", () => {
    const before = "<p>one</p><p>old</p><p>three</p>";
    const after = "<p>one</p><p>new</p><p>three</p>";
    const diff = storageFormatDiff(before, after);
    expect(diff).toHaveLength(3);
    expect(diff[1]!.kind).toBe("modified");
    expect(diff[1]!.beforeHtml).toBe("<p>old</p>");
    expect(diff[1]!.afterHtml).toBe("<p>new</p>");
  });

  it("handles a heading rewrite (modified)", () => {
    const before = "<h2>API Reference</h2><p>intro</p>";
    const after = "<h2>API Guide</h2><p>intro</p>";
    const diff = storageFormatDiff(before, after);
    expect(diff[0]!.kind).toBe("modified");
    expect(diff[0]!.beforeHtml).toBe("<h2>API Reference</h2>");
    expect(diff[0]!.afterHtml).toBe("<h2>API Guide</h2>");
  });

  it("handles a table row change", () => {
    const before = "<table><tr><td>old endpoint</td></tr></table>";
    const after = "<table><tr><td>new endpoint</td></tr></table>";
    const diff = storageFormatDiff(before, after);
    const modifiedRow = diff.find((d) => d.kind === "modified");
    expect(modifiedRow).toBeDefined();
  });

  it("strips Confluence macros from output blocks via the sanitizer", () => {
    const before = '<p>The <ac:structured-macro ac:name="status">deprecated</ac:structured-macro> endpoint…</p>';
    const after = "<p>The new endpoint…</p>";
    const diff = storageFormatDiff(before, after);
    const block = diff[0]!;
    expect(block.beforeHtml).not.toContain("ac:structured-macro");
    expect(block.beforeHtml).toContain("deprecated");
  });

  it("handles empty before (entire content is added)", () => {
    const diff = storageFormatDiff("", "<p>brand new</p>");
    expect(diff).toHaveLength(1);
    expect(diff[0]!.kind).toBe("added");
  });

  it("handles empty after (entire content is removed)", () => {
    const diff = storageFormatDiff("<p>gone</p>", "");
    expect(diff).toHaveLength(1);
    expect(diff[0]!.kind).toBe("removed");
  });
});
