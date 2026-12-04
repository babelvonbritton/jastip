// @vitest-environment jsdom
// Lightbox viewer (v0.10.1): the shared full-screen photo viewer —
// centred image, Esc/×/backdrop close, +/− zoom steps.
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import Lightbox from "@/components/Lightbox";

afterEach(cleanup);

// jsdom has no <dialog>.showModal: stub it (open/close via the
// attribute, which is what dialog.open reflects) so the top-layer
// flows can be exercised.
beforeEach(() => {
  const proto = HTMLDialogElement.prototype as HTMLDialogElement & {
    showModal?: () => void;
    close?: () => void;
  };
  if (typeof proto.showModal !== "function") {
    proto.showModal = function (this: HTMLDialogElement) {
      this.setAttribute("open", "");
    };
  }
  if (typeof proto.close !== "function") {
    proto.close = function (this: HTMLDialogElement) {
      this.removeAttribute("open");
    };
  }
});

const SRC = "data:image/jpeg;base64,/9j/4AAQSkZJRg==";

describe("Lightbox", () => {
  it("stays closed (no open attribute) when closed", () => {
    // The dialog stays mounted while closed so showModal/close
    // can be driven from the `open` prop — assert it is not open
    // rather than absent.
    render(<Lightbox src={SRC} alt="Foto PRD-001" open={false} onClose={() => {}} />);
    const dlg = screen.getByTestId("lightbox") as HTMLDialogElement;
    expect(dlg.hasAttribute("open")).toBe(false);
  });

  it("centres the image in a full-viewport top-layer dialog when open", () => {
    render(<Lightbox src={SRC} alt="Foto PRD-001" open onClose={() => {}} />);
    const dlg = screen.getByRole("dialog", { name: "Foto PRD-001" });
    // Explicit full-viewport sizing (not margin:auto centring,
    // which Tailwind preflight kills on <dialog>).
    expect(dlg.className).toContain("w-screen");
    expect(dlg.className).toContain("h-dvh");
    expect(dlg.className).toContain("bg-black/85");
    const img = screen.getByAltText("Foto PRD-001");
    // The flex centring lives two levels up (transform wrapper
    // between the image and the centring flexbox), not on the
    // dialog itself.
    const centre = img.parentElement?.parentElement;
    expect(centre?.className).toContain("items-center");
    expect(centre?.className).toContain("justify-center");
    expect(img.className).toContain("max-h-[82vh]");
    expect(img.className).toContain("max-w-[92vw]");
    expect(img.className).toContain("object-contain");
    expect(screen.getByText("100%")).toBeTruthy();
  });

  it("Esc closes, × closes, +/− step the zoom", () => {
    const onClose = vi.fn();
    render(<Lightbox src={SRC} alt="Foto PRD-001" open onClose={onClose} />);
    fireEvent.click(screen.getByRole("button", { name: "Perbesar" }));
    expect(screen.getByText("150%")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Perbesar" }));
    expect(screen.getByText("200%")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Perkecil" }));
    expect(screen.getByText("150%")).toBeTruthy();
    // Esc arrives as the dialog's `cancel` event, not a window
    // keydown.
    const dlg = screen.getByRole("dialog", { name: "Foto PRD-001" });
    fireEvent(dlg, new Event("cancel", { cancelable: true }));
    expect(onClose).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole("button", { name: "Tutup" }));
    expect(onClose).toHaveBeenCalledTimes(2);
  });

  it("a tap on the backdrop (outside the image) closes", () => {
    const onClose = vi.fn();
    render(<Lightbox src={SRC} alt="Foto PRD-001" open onClose={onClose} />);
    const stage = screen.getByRole("dialog", { name: "Foto PRD-001" }).firstChild as HTMLElement;
    fireEvent.pointerDown(stage, { pointerId: 1, clientX: 5, clientY: 5 });
    fireEvent.pointerUp(stage, { pointerId: 1, clientX: 5, clientY: 5 });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("clicks inside the viewer never leak to an ancestor's onClick", () => {
    // Regression (v0.10.1 smoke): the dialog is rendered inside
    // the photo's card, and the product card's <article> opens the
    // edit modal on click — taps on ×, +/− and the backdrop used
    // to bubble up through the dialog to the article.
    const onCardClick = vi.fn();
    const onClose = vi.fn();
    render(
      <div onClick={onCardClick}>
        <Lightbox src={SRC} alt="Foto PRD-001" open onClose={onClose} />
      </div>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Tutup" }));
    fireEvent.click(screen.getByRole("button", { name: "Perbesar" }));
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(onCardClick).not.toHaveBeenCalled();
  });
});
