// Senior-tester fix: admin charts are hand-rolled SVG/CSS (recharts
// removed for bundle). Render contract: real data renders bars/area/
// donut with labels, empty data renders without crashing.
import { describe, expect, it } from "vitest";
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  DailyRevenueBarChart,
  OrdersByStatusPieChart,
  RevenueAreaChart,
  TopMedicinesBarChart,
} from "@/components/app/admin/charts";

const h = React.createElement;
const daily = [
  { label: "Mon 22 Dec", date: "2026-12-22", revenue: 0 },
  { label: "Tue 23 Dec", date: "2026-12-23", revenue: 1200 },
  { label: "Wed 24 Dec", date: "2026-12-24", revenue: 800 },
];

describe("admin charts (no recharts)", () => {
  it("daily revenue bars render with day labels", () => {
    const html = renderToStaticMarkup(
      h(DailyRevenueBarChart, { data: daily, ariaLabel: "Daily revenue", revenueLabel: "Revenue" }),
    );
    expect(html).toContain("Mon");
    expect(html).toContain("Wed");
  });

  it("empty data renders without crashing", () => {
    expect(
      renderToStaticMarkup(h(DailyRevenueBarChart, { data: [], ariaLabel: "x", revenueLabel: "y" })),
    ).toContain("h-64");
    expect(
      renderToStaticMarkup(h(RevenueAreaChart, { data: [], ariaLabel: "x", revenueLabel: "y" })),
    ).toContain("<svg");
    expect(
      renderToStaticMarkup(
        h(TopMedicinesBarChart, { data: [], ariaLabel: "x", revenueUnitsLabel: (q: number) => `${q} units` }),
      ),
    ).toContain("h-64");
    expect(
      renderToStaticMarkup(h(OrdersByStatusPieChart, { data: [], ariaLabel: "x" })),
    ).toContain("<svg");
  });

  it("area, top medicines and donut render", () => {
    expect(
      renderToStaticMarkup(h(RevenueAreaChart, { data: daily, ariaLabel: "x", revenueLabel: "y" })),
    ).toContain("<polyline");
    expect(
      renderToStaticMarkup(
        h(TopMedicinesBarChart, {
          data: [{ name: "Paracetamol", qty: 5, revenue: 500 }],
          ariaLabel: "x",
          revenueUnitsLabel: (q: number) => `${q} units`,
        }),
      ),
    ).toContain("Paracetamol");
    expect(
      renderToStaticMarkup(
        h(OrdersByStatusPieChart, {
          data: [
            { name: "Delivered", value: 3, status: "DELIVERED" },
            { name: "Pending", value: 1, status: "PENDING" },
          ],
          ariaLabel: "Orders",
          centerLabel: "orders",
        }),
      ),
    ).toContain("Delivered");
  });
});
