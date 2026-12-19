"""Export an offline, synthetic Sigil shift report from four reference models.

python -I -B research/offline/build_shift_lab.py <new-file.html>
"""
import json
from pathlib import Path
import sys

HERE = Path(__file__).resolve().parent


def render():
    sys.path.insert(0, str(HERE))
    try:
        import cluster_weights
        import coverage_bounds
        import facility_timing
        import origin_quorum
    finally:
        sys.path.pop(0)
    coverage = coverage_bounds.demo()
    clusters = cluster_weights.demo()
    notices = facility_timing.demo()
    origins = origin_quorum.demo()
    if ([row["state"] for row in notices] != ["planned", "withheld", "confirmed"]
            or notices[1]["reason"] != "actual_after_publication"
            or notices[2]["relation"] != "earlier"
            or [r["cutoff"] for r in origins] != [0, 10, 12, 15, 20, 22, 25, 30]
            or [r["value"] for r in origins] != [None, None, None, 124, None, None, 145, None]
            or [row["state"] for row in origins] != [
                "unseen", "single", "single", "confirmed", "single", "single", "confirmed", "disputed"]
            or coverage["missing_by_group"] != {"large": 6, "small": 30}
            or coverage["accepted_mean_bps"] != 131.25
            or (coverage["eligible"], coverage["observed"]) != (100, 64)
            or (coverage["lower_bps"], coverage["upper_bps"]) != (-96, 264)
            or coverage["post_stratified_mean_bps"] != 180
            or clusters["n_events"] != 10 or clusters["n_clusters"] != 3
            or (clusters["row_mean_bps"], clusters["equal_shock_mean_bps"]) != (20, -50)):
        raise ValueError("Scenario changed. Reconcile explanatory copy before exporting.")
    packet = json.dumps(dict(coverage=coverage, notices=notices, origins=origins, clusters=clusters),
                        allow_nan=False, separators=(",", ":")).replace("<", r"\u003c")
    return (HERE / "shift_lab.html").read_text(encoding="utf8").replace("__LAB_PACKET__", packet)


if __name__ == "__main__":
    destination = Path(sys.argv[1])
    if destination.suffix.lower() != ".html":
        raise ValueError("Expected a new .html file")
    output = render()
    with destination.open("x", encoding="utf8", newline="\n") as out:
        out.write(output)
