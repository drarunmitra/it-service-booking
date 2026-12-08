import { describe, expect, it } from "vitest";
import { allowedNext, canTransition, isTerminal } from "./booking";
import { balancePaise, formatRupees, totalDuePaise } from "./pricing";

describe("booking transitions", () => {
  it("lets a technician move an assigned job en route, and nothing else", () => {
    expect(allowedNext("assigned", "technician")).toEqual(["en_route"]);
  });
  it("stops customers confirming their own booking", () => {
    expect(canTransition("requested", "confirmed", "customer")).toBe(false);
  });
  it("treats paid and cancelled as terminal with no exits", () => {
    for (const s of ["paid", "cancelled"] as const) {
      expect(isTerminal(s)).toBe(true);
      for (const r of ["admin", "technician", "customer"] as const) {
        expect(allowedNext(s, r)).toEqual([]);
      }
    }
  });
});

describe("pricing", () => {
  const charge = { pricePaise: 35000, travelFeePaise: 15000, items: [{ quantity: 2, unitPricePaise: 10000 }] };
  it("adds price, travel and parts", () => expect(totalDuePaise(charge)).toBe(70000));
  it("never reports a negative balance", () => {
    expect(balancePaise(charge, 50000)).toBe(20000);
    expect(balancePaise(charge, 99999)).toBe(0);
  });
  it("formats rupees with Indian grouping", () => {
    expect(formatRupees(250000)).toBe("₹2,500");
    expect(formatRupees(12345678)).toBe("₹1,23,456.78");
  });
});
