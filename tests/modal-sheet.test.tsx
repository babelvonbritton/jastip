// @vitest-environment jsdom
import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import Modal from "@/components/Modal";

afterEach(cleanup);

// Desktop dialogs are centered floating boxes, never bottom sheets
// (v1.0.10). The sheet variant carries the modal-sheet marker so
// the desktop media query in globals.css can release its bottom
// pin at >=1024px; the centered variant, Lightbox and progress
// overlay center on their own. The actual centering is covered by
// the Playwright smoke (1280px centered, 390px bottom-anchored).

describe("Modal sheet variant (v1.0.10)", () => {
  it("sheet variant carries the modal-sheet marker", () => {
    const { container } = render(
      <Modal open onClose={() => {}} title="Hapus?">
        <p>isi</p>
      </Modal>,
    );
    expect(container.querySelector("dialog.modal-sheet")).not.toBeNull();
  });

  it("centered variant does not carry modal-sheet", () => {
    const { container } = render(
      <Modal open onClose={() => {}} title="Status" variant="centered">
        <p>isi</p>
      </Modal>,
    );
    expect(container.querySelector("dialog.modal-sheet")).toBeNull();
  });
});
