---
id: OR-S5
title: Card reader at the counter
created: 2026-12-06
updated: 2026-12-06
---

## Destination
A buyer at the counter pays by card without the clerk typing the amount twice.

## In short
Goal: the card reader takes the amount from the till. Done you can check: the sample sale reaches the reader with its amount.

## Analysis
The clerk types each amount twice today, once in the till and once on the reader.

### Canvas
- Current: Till -> Clerk types the amount -> Card reader
- Proposed: Till -> Payment service -> Card reader
- Provisional: one way it could go, nothing is chosen yet.
- Example: a sale of three apples at the counter.

## Decisions for you
1. Route: how does the amount reach the reader?
   Recommended: Through the payment service
   Option B: Straight from the till over the cable
   Gets: No service to run
   Costs: Each till needs its own driver

## Decisions

## Out of scope
Refunds at the counter.
