# Sigil shift handoff · December 15, 2026

## Start here

The hourly coordinator owns dispatch. Follow the [rounds in the shift plan](shift-plan-2026-12-15.md). Each ET round from 13 through 22 has a separate topic. Stop new assignments at 22:30 and finish by 23:00, or earlier if Theo pauses or returns. No deployments, broker interactions, production reads or writes, paid calls or Git mutations. A planned round does not prove a worker actually ran. Preserve failures and record absences. Keep the separate recurring 09:00 Cursor job and earlier Claude maintenance workflow independent.

## Results checked before 13:00

These local drafts are outside the application. Each has a matching isolated Python test under `tests/test_<name>.py`. The four new modules had 26 passing test methods together. The broader targeted offline run passed 50 Python tests. No real issuer or portfolio data was used.

| Module under research/offline | Demonstration | Follow-up |
|---|---|---|
| facility_timing | Withhold the January 2 notice received January 9 because its restart interval extends past publication. An explicitly corrected interval then qualifies. | Preserve the difference between missing publication and date-only precision. Never infer first public disclosure from receipt. |
| origin_quorum | Two mirrors of A give one origin. A and B can confirm. A rewrite at the same revision withdraws agreement from its receipt onward. | Test time-versioned alias maps. Canonical IDs are currently required. Do not count two unknown parents as separate origins. |
| coverage_bounds | Observed 64 of 100 average +1.3125%. Under a ±5% assumption for missing outcomes, the full roster can span −0.96% to +2.64%. | Validate disjoint membership using individual IDs before aggregation. The +1.80% reweighted estimate assumes representative observations within each group. |
| cluster_weights | Ten issuer events average +0.20% per event and −0.50% per shared shock. | Define the grouping window and weighting before looking at returns. The synthetic three-shock example is descriptive. |

## External work

- Grok 4.7 High reported 15 passing assertions for `source_quorum` and 16 for its separate duplicate-notice prototype. These are cloud reports. The local implementations were independently written. No direct equivalence of the two implementations has been established.
- Grok demonstrated a chain of title similarities. Two neighboring overlaps of 3/5 can join endpoints sharing only 2/6. The coordinator independently reproduced the ratios. Use event identifiers and milestones before comparing text.
- Claude Opus 5.5 Medium provided the stress case, cluster comparison and study critiques. The arithmetic was independently checked. The missing 6 large and 30 small issuers averaging −2% and −4% respectively bring the combined result to −0.48%. These are assumptions.
- Gemma prepared small synthetic fixtures and labels. Treat them as unverified candidates. Keep shell access off. A draft test or an agent's own assertion count does not establish correctness.

## 13:00 ET dispatch

The coordinator sent this round manually. Skip another 13:00 assignment even if the scheduled wake is delayed. Next is 14:00 ET, restart versus forecast.

- Astra Build added `research/offline/shift15_13.py` and eight test methods. Astra Plan checked the contract across 6,561 offset and timestamp combinations. The coordinator reran 58 offline Python tests including these eight. All passed.
- A full date alone stays a calendar day. A timestamp with no offset is invalid in this profile. Keep the original date and do not assign a time of day. The four-field eligibility function checks chronology. The caller must still apply the separate receipt cutoff.
- In an independent local check, March 8 and November 1 in New York lasted 23 and 25 hours respectively. Publication at 01:30 with offset −04:00 and receipt at 01:30 with offset −05:00 on November 1 were one hour apart. The facility snapshot stayed planned one microsecond before receipt and confirmed at receipt.
- Grok planned, wrote and reported 13 passing checks on a separate clock prototype. Its two spring UTC bounds matched the local check. Grok rejects fractional seconds, while the local parser accepts up to six decimal places. The Grok check orders two timestamps. It cannot by itself show what was known at a separate decision time. The full cloud code was unavailable in the accessible text, so it has not been independently replayed.
- Bionic completed four synthetic exercises. Its suggested labels remain candidates. A local time without a zone cannot establish an instant.
- Claude's invented example produced 175 basis points on 60 exact observations and 210 on all 100. The implied bias is −35 basis points. Under the assumed missing outcomes of −100 to +400 basis points, the full mean ranges from 65 to 265. A nonzero pre-event return warrants investigation. It cannot establish a clock error on its own.

## Reproduce the lab

From the checkout root, with an unused output path, run these offline commands. The generated HTML has no external dependencies. Checks exercise a simulated document, so browser layout still needs a visual pass.

```text
python -I -B research/offline/build_shift_lab.py <new-output.html>
node research/offline/check_shift_lab.mjs <new-output.html>
```

The exported file is a snapshot of these experiments. It does not send tasks or report live worker state.
