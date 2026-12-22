# ADR-001: Counted hauls stay counts

**Status:** Accepted · **Date:** 2026-12-22 · **Feature:** pharma-precursor-busts

## Context
Pharma busts are reported in bottles and tablets. The whole app is built on `quantityKg`.

## Decision
Add optional `count` + `unit` to a record. Counted hauls carry `quantityKg: 0`, show their real count, and get a separate severity scale. Kg totals stay weight-only.

## Alternatives Considered
| Alternative | Why not |
|---|---|
| Convert to estimated kg | A 40k-bottle syrup bust becomes ~4 t and swamps every heroin/ganja total; numbers would be invented. |
| Precursors only | Misses most of the pharma volume. |

## Consequences
Every place that prints one haul must use `formatHaul`. Totals stay honest; pharma busts don't show in kg rankings.
