---
id: OR-S1
title: Faster checkout
created: 2026-12-01
updated: 2026-12-02
---

## Destination
Checkout takes one screen instead of three.

## In short
Goal: a returning buyer pays in one screen. Done you can check: the sample order goes through with one press.

## Analysis
The three screens each ask for something the account already holds.

## Path
1. Cart page (web/cart.js:12) where the button is
2. Payment step (web/pay.js:40) changes

## Excerpts
web/cart.js:12
```
const next = () => go("address");
```

## Decisions for you
1. Saved card: is it used without asking?
   Recommended: Yes, with a line saying which card
   Option B: Ask every time
   Gets: Nothing paid by surprise
   Costs: The second screen stays
2. Guest buyers keep the three screens?
   Recommended:
   - Yes, for now
   - A later plan covers them
   The other answer costs: a guest form on the one screen

## Decisions
- D-1: Which buyers? Answer: Returning buyers only. Decided by: default on 2026-12-01

## Out of scope
Refunds.
