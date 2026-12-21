// @vitest-environment jsdom
import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import Modal from "@/components/Modal";

afterEach(cleanup);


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
