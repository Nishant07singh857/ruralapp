// Component tests for the core UI primitives (audit B-C4: zero
// component tests for 323 .tsx files). No Testing Library / jsdom in
// the dependency tree and this batch may not add deps, so these render
// with react-dom/server in the existing node environment — real React
// rendering of the real components, asserting the contract callers
// rely on: element, data-slot/variant hooks, disabled/loading/aria
// behaviour, class merging, and asChild composition. Interaction
// (click/keyboard) still needs a DOM environment; that remains a gap
// until @testing-library/react + jsdom are approved as devDeps.
import { describe, expect, it } from "vitest";
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { Button, buttonVariants } from "@/components/ui/button";
import { Badge, badgeVariants } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";

const render = (el: React.ReactElement) => renderToStaticMarkup(el);
const h = React.createElement;

describe("Button primitive", () => {
  it("renders a real <button> with label, slot and default variant", () => {
    const html = render(h(Button, null, "Dawai khojein"));
    expect(html).toContain("<button");
    expect(html).toContain('data-slot="button"');
    expect(html).toContain('data-variant="default"');
    expect(html).toContain("Dawai khojein");
    expect(html).not.toMatch(/\sdisabled(\s|=|>)/);
  });

  it("honours the 48px touch floor in every size (min-h-12 / size-12)", () => {
    for (const size of ["default", "sm", "lg", "icon", "icon-sm"] as const) {
      const cls = buttonVariants({ size });
      expect(cls, size).toMatch(/min-h-1[24]|size-12/);
    }
  });

  it("loading disables, sets aria-busy and keeps the label", () => {
    const html = render(h(Button, { loading: true }, "Bhej rahe hain"));
    expect(html).toMatch(/\sdisabled(\s|=|>)/);
    expect(html).toContain('aria-busy="true"');
    expect(html).toContain('data-loading="true"');
    expect(html).toContain("Bhej rahe hain");
    expect(html).toContain("animate-spin");
  });

  it("disabled and type pass through; caller className merges last", () => {
    const html = render(
      h(Button, { disabled: true, type: "submit", className: "w-full" }, "OK"),
    );
    expect(html).toContain('type="submit"');
    expect(html).toMatch(/\sdisabled(\s|=|>)/);
    expect(html).toContain("w-full");
  });

  it("asChild renders the child anchor, not a nested button", () => {
    const html = render(
      h(Button, { asChild: true }, h("a", { href: "/medicines" }, "Medicines")),
    );
    expect(html).toContain('<a href="/medicines"');
    expect(html).not.toContain("<button");
    expect(html).toContain('data-slot="button"');
  });

  it("arrowChip is decorative (aria-hidden) and suppressed while loading", () => {
    const chip = render(h(Button, { arrowChip: true }, "Aage"));
    expect(chip).toContain('data-slot="arrow-chip"');
    expect(chip).toContain('aria-hidden="true"');
    const loading = render(h(Button, { arrowChip: true, loading: true }, "Aage"));
    expect(loading).not.toContain('data-slot="arrow-chip"');
  });

  it("every variant produces distinct classes", () => {
    const variants = ["default", "lime", "destructive", "outline", "secondary", "ghost", "link"] as const;
    const classes = variants.map((v) => buttonVariants({ variant: v }));
    expect(new Set(classes).size).toBe(variants.length);
  });
});

describe("Badge primitive", () => {
  it("renders a span with slot and children", () => {
    const html = render(h(Badge, null, "Verified"));
    expect(html).toContain("<span");
    expect(html).toContain('data-slot="badge"');
    expect(html).toContain("Verified");
  });

  it("asChild composes onto an anchor", () => {
    const html = render(h(Badge, { asChild: true }, h("a", { href: "/help" }, "Help")));
    expect(html).toContain('<a href="/help"');
    expect(html).toContain('data-slot="badge"');
  });

  it("variant classes differ and caller className is kept", () => {
    expect(badgeVariants({ variant: "default" })).not.toBe(
      badgeVariants({ variant: "destructive" }),
    );
    const html = render(h(Badge, { className: "ms-2" }, "New"));
    expect(html).toContain("ms-2");
  });
});

describe("Card primitive", () => {
  it("renders card surface with header/title/content slots", () => {
    const html = render(
      h(
        Card,
        null,
        h(CardHeader, null, h(CardTitle, null, "Order #1")),
        h(CardContent, null, "Paracetamol 500mg"),
      ),
    );
    expect(html).toContain('data-slot="card"');
    expect(html).toContain('data-variant="default"');
    expect(html).toContain("Order #1");
    expect(html).toContain("Paracetamol 500mg");
  });

  it("variant switches the surface tokens", () => {
    const forest = render(h(Card, { variant: "forest" }, "x"));
    expect(forest).toContain('data-variant="forest"');
    expect(forest).toContain("bg-sw-forest");
    const sage = render(h(Card, { variant: "sage" }, "x"));
    expect(sage).toContain("bg-sw-sage");
  });
});

describe("Input primitive", () => {
  it("renders an input with slot, type and accessible name passthrough", () => {
    const html = render(
      h(Input, { type: "tel", "aria-label": "Mobile number", placeholder: "98XXXXXXXX" }),
    );
    expect(html).toContain("<input");
    expect(html).toContain('data-slot="input"');
    expect(html).toContain('type="tel"');
    expect(html).toContain('aria-label="Mobile number"');
  });

  it("keeps the >=3:1 field border token and 48px floor (audit A-12)", () => {
    const html = render(h(Input, null));
    expect(html).toContain("border-input");
    expect(html).not.toContain("border-sw-hairline");
    expect(html).toContain("min-h-12");
  });

  it("aria-invalid and disabled pass through for form error wiring", () => {
    const html = render(h(Input, { "aria-invalid": true, disabled: true }));
    expect(html).toContain('aria-invalid="true"');
    expect(html).toMatch(/\sdisabled(\s|=|>)/);
  });
});
