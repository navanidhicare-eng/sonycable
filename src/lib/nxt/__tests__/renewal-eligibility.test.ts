import test from "node:test";
import assert from "node:assert/strict";
import { evaluateNxtRenewalEligibility } from "../renewal-eligibility";

const NOW = new Date("2026-12-26T07:00:00+05:30");

test("returns RECHARGE (NEW) when expiryDate is missing", () => {
  const res = evaluateNxtRenewalEligibility({
    customerType: "CABLE",
    stbId: "100539265055164",
    lastRechargeDate: null,
    expiryDate: null,
    now: NOW,
  });
  assert.equal(res.action, "RECHARGE");
  assert.equal(res.allowed, true);
  assert.equal(res.nxtType, "NEW");
});

test("returns RECHARGE (NEW) when box is expired even if lastRechargeDate < 15 days", () => {
  const res = evaluateNxtRenewalEligibility({
    customerType: "CABLE",
    stbId: "100539265055164",
    lastRechargeDate: new Date("2026-12-20T10:00:00+05:30"),
    expiryDate: new Date("2026-12-25T10:00:00+05:30"),
    now: NOW,
  });
  assert.equal(res.action, "RECHARGE");
  assert.equal(res.allowed, true);
  assert.equal(res.nxtType, "NEW");
});

test("returns LOCKED when active box was recharged 0 days ago", () => {
  const res = evaluateNxtRenewalEligibility({
    customerType: "CABLE",
    stbId: "100539265055164",
    lastRechargeDate: new Date("2026-12-26T01:00:00+05:30"),
    expiryDate: new Date("2027-01-25T00:00:00+05:30"),
    now: NOW,
  });
  assert.equal(res.action, "LOCKED");
  assert.equal(res.allowed, false);
  assert.equal(res.daysRemaining, 16);
  assert.equal(res.label, "Renew in 16d");
});

test("returns LOCKED with 1 day left when active box was recharged 15 days ago", () => {
  const res = evaluateNxtRenewalEligibility({
    customerType: "CABLE",
    stbId: "100539265055164",
    lastRechargeDate: new Date("2026-12-11T22:00:00+05:30"),
    expiryDate: new Date("2027-01-10T00:00:00+05:30"),
    now: NOW,
  });
  assert.equal(res.action, "LOCKED");
  assert.equal(res.allowed, false);
  assert.equal(res.daysRemaining, 1);
  assert.equal(res.label, "Renew in 1d");
});

test("returns RENEWAL (RENEW) at exact 16-day boundary (14 Days Left)", () => {
  const res = evaluateNxtRenewalEligibility({
    customerType: "CABLE",
    stbId: "100539265055164",
    lastRechargeDate: new Date("2026-12-10T22:00:00+05:30"),
    expiryDate: new Date("2027-01-09T00:00:00+05:30"),
    now: NOW,
  });
  assert.equal(res.action, "RENEWAL");
  assert.equal(res.allowed, true);
  assert.equal(res.nxtType, "RENEW");
  assert.equal(res.label, "Renewal");
});

test("returns RENEWAL (RENEW) for active box with unknown lastRechargeDate", () => {
  const res = evaluateNxtRenewalEligibility({
    customerType: "CABLE",
    stbId: "100539265055164",
    lastRechargeDate: null,
    expiryDate: new Date("2027-01-05T00:00:00+05:30"),
    now: NOW,
  });
  assert.equal(res.action, "RENEWAL");
  assert.equal(res.allowed, true);
  assert.equal(res.nxtType, "RENEW");
});

test("does not apply 15-day NXT lock to DTH or missing STB", () => {
  const res = evaluateNxtRenewalEligibility({
    customerType: "DTH",
    stbId: "100539265055164",
    lastRechargeDate: new Date("2026-12-25T10:00:00+05:30"),
    expiryDate: new Date("2027-01-25T00:00:00+05:30"),
    now: NOW,
  });
  assert.equal(res.action, "RECHARGE");
  assert.equal(res.allowed, true);
  assert.equal(res.nxtType, "NEW");
});
