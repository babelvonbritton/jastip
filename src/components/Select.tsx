"use client";

import { createElement, type SelectHTMLAttributes } from "react";

// Every dropdown in the app goes through this component. The
// brand-select class (appearance: base-select) styles the native
// control, so it looks custom while the browser keeps keyboard
// navigation, top-layer rendering and form integration.
// <selectedcontent> is rendered through createElement so no JSX
// declaration is needed for it.
export default function Select({
  children,
  className,
  ...props
}: SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <select {...props} className={`brand-select ${className ?? ""}`}>
      <button type="button">{createElement("selectedcontent")}</button>
      {children}
    </select>
  );
}
