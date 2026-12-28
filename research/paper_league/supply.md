# Supplier price shocks · experiment 1

## Question

When a supplier moves unexpectedly, do its downstream users move in the same
direction at the next five opening marks? This test uses a **stock-price
proxy**. Earnings, financing and investor sentiment can all move a supplier.
A price shock cannot establish a shortage or show which side of a transaction
benefited. Some disruptions could even lift a supplier's margin while hurting
its customers. A negative result counts against this particular hypothesis.

[Study 55](../../docs/spillovers.md) increased forecast error by 0.034%, had
no stock above its 40% industry-flow coverage threshold and used an undated
input-output vintage. That matrix stays out. This experiment tests the
opposite direction with named product and service dependencies. It has no
sales-share estimates and cannot clear Study 55's coverage requirement.
The only use here is a separate simulated challenger.

## Frozen rule before the retrospective test

1. Evaluate every five sessions at the close. Use 127 adjusted closes from
   the common 36-stock panel plus SPY. Withhold the five most recent daily
   returns. On the preceding 121 daily returns, regress each supplier on an
   intercept, SPY, the equal-weight return of its other sector peers excluding
   the buyer, and that buyer's own return. These controls reduce market, sector
   and already-shared moves. They cannot isolate a causal shock.
2. For each withheld day use that day's known controls with the frozen fit.
   Divide the supplier error by the training residual standard deviation
   (117 degrees of freedom) times the square root of one plus prediction
   leverage. A singular or effectively deterministic fit contributes zero.
3. Admit only shocks **after** the dated disclosure, skipping its entire
   calendar day. Keep the most recent move of at least two residual standard
   deviations per link. Divide by three and clip to ±1, retaining sign. Its
   strength halves every three sessions. Windows do not overlap.
4. Average across all eligible disclosed suppliers of each downstream firm,
   including quiet links at zero. No two-hop propagation. The [common
   simulator](directional.md) centers all 36 scores and simulates the resize
   at the next open. A zero score means no direct opinion, though centering
   can change that stock's weight.

## Fixed disclosures

These 16 dated issuer announcements define 19 directed links to 12 buyers.
The date is a public observation, not necessarily the first relationship
date. The panel includes announced deployments, pre-release products,
cloud services and one distribution agreement. Parent company equities
stand in for their businesses and joint ventures. GE's business mix changed
during the sample. Older links may be stale. The rule tracks historical
product exposure through this round and does not assert contract continuity,
direct billing, current volume or supplier concentration. Unlisted pairs
remain unknown. Membership and these links were selected retrospectively.

| Public date | Supplier | User | Issuer evidence |
|---|---|---|---|
| 2019-07-23 | SLB | CVX | [OneSubsea Gulf of Mexico equipment and services framework](https://www.slb.com/newsroom/press-release/2019/pr-2019-0723-slb-oss-chevron) |
| 2020-01-27 | GE | BA | [GE9X engines on the Boeing 777X test flight](https://www.geaerospace.com/news/articles/product-technology/ge-aviation-powers-first-flight-boeing-777x) |
| 2020-07-21 | DE | HD | [Deere products in announced outdoor power assortment](https://ir.homedepot.com/news-releases/2020/07-21-2020-140058673) |
| 2021-09-15 | MSFT | WFC | [Azure selected for bank cloud infrastructure](https://newsroom.wf.com/news-releases/news-details/2021/Wells-Fargo-Announces-New-Digital-Infrastructure-Strategy-and-Strategic-Partnerships-With-Microsoft-Google-Cloud/default.aspx) |
| 2021-11-30 | AMZN | GS | [Goldman financial data platform on AWS](https://www.goldmansachs.com/pressroom/press-releases/2021/goldman-sachs-aws-announcement-30-nov-2021) |
| 2021-12-02 | AMZN | PFE | [AWS support for pharmaceutical development and manufacturing](https://press.aboutamazon.com/2021/12/aws-helps-pfizer-accelerate-drug-development-and-clinical-manufacturing) |
| 2022-02-16 | AMD | AMZN | [C6a cloud instances using EPYC](https://www.amd.com/en/newsroom/press-releases/2022-2-16-amd-continues-driving-high-performance-cloud-compu.html) |
| 2022-04-06 | AMZN | BA | [AWS infrastructure for Boeing applications](https://press.aboutamazon.com/2022/4/boeing-and-aws-join-forces-to-transform-aerospace-design-and-manufacturing) |
| 2022-04-06 | MSFT | BA | [Microsoft Cloud migration announced](https://news.microsoft.com/source/2022/04/06/boeing-and-microsoft-deepen-partnership-in-digital-aviation) |
| 2022-09-20 | NVDA | AMZN, MSFT, ORCL | [H100 cloud offerings under development](https://nvidianews.nvidia.com/news/nvidia-hopper-in-full-production) |
| 2022-11-10 | AMD | MSFT, ORCL | [Azure VM preview and OCI E5 using EPYC](https://ir.amd.com/news-events/press-releases/detail/1100/offering-unmatched-performance-leadership-energy-efficiency-and-next-generation-architecture-amd-brings-4th-gen-amd-epyc-processors-to-the-modern-data-center) |
| 2023-05-23 | AVGO | AAPL | [Multi-year RF and connectivity component agreement](https://www.apple.com/newsroom/2023/05/apple-announces-multibillion-dollar-deal-with-broadcom/) |
| 2023-08-02 | INTC | AMZN | [Fourth-generation Xeon EC2 availability](https://www.intel.com/content/www/us/en/newsroom/news/4th-gen-intel-xeon-momentum-grows-in-cloud.html) |
| 2023-11-29 | AMZN | MRK | [AWS infrastructure for clinical development](https://press.aboutamazon.com/2023/11/aws-and-accenture-help-merck-use-cloud-technology-to-reduce-drug-discovery-time-and-accelerate-clinical-trial-development) |
| 2024-04-09 | RTX | BA | [Three-year Collins wheel and brake distribution renewal](https://services.boeing.com/news/boeing-collins-aerospace-parts-distribution-agreement) |
| 2026-12-15 | SLB | XOM | [OneSubsea contract for ExxonMobil Guyana](https://www.slb.com/newsroom/press-release/2026/pr-2026-1215-slb-oss-emgl) |

## Mechanism checks

Use the same 180 disjoint five-session windows as the primary comparison,
starting at the May 19, 2023 open. Score the net buyer score times its
subsequent five-session open-to-open return relative to its other sector
members. Average across active buyers per window, with quiet windows set
to zero. This is a signal diagnostic in basis points before costs. It is
not portfolio P&L. Fit the same model with every direction reversed as a
negative control. Also test 1.5 and 2.5 standard deviations either side of
the fixed 2.0 cutoff. Report four-window circular block confidence ranges
from 5,000 draws. These exploratory variants cannot change the competition.

## Results on the common historical panel

| Rule | Active windows out of 180 | Link flags | Mean diagnostic, bp | Central 95% range, bp |
|---|---:|---:|---:|---:|
| Fixed two-standard-deviation rule | 150 | 692 | −9.34 | −26.80 to +6.11 |
| Same rule with directions reversed | 160 | 692 | −6.92 | −23.09 to +8.69 |
| Lower cutoff of 1.5 | 173 | 1,279 | −5.16 | −15.30 to +4.88 |
| Higher cutoff of 2.5 | 123 | 408 | −7.79 | −28.73 to +10.54 |

The primary rule reached 11 buyers. One supplier can trigger multiple links,
so the 692 flags are dependent. AMD accounted for 138. The paired difference
versus reversing all links was −2.41 bp per window, with a range from −24.02
to +17.91 bp. Reversal also changes the target universe. All ranges include
zero. The test found no convincing delayed continuation or justification
for flipping the sign. The Jan 28 comparison preserves the original direction.

Run `python -B -m unittest research.paper_league.test_supply` from the repo.
For the independent diagnostic run
`python -B -m research.paper_league.supply_build PANEL.json`, passing one
or more non-overlapping symbol files. Each private panel maps ticker to
session date to adjusted daily [open, close] in USD. Supply the original
IEX snapshot with 127 warmup dates and 901 sessions through Dec 21, 2026.
The history can be revised. The repository only publishes aggregate results.

