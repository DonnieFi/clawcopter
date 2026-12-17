use serde::Serialize;

use crate::detector::{Detection, Observation, ObservationSummary};

const MATCH_DISTANCE: f32 = 1.2;
const REARRANGE_DISTANCE: f32 = 0.06;
const REARRANGE_MIN_IOU: f32 = 0.30;
const OCCLUDER_AMBIGUITY_COVERAGE: f32 = 0.20;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ComparisonObject {
    pub status: String,
    pub class: String,
    pub uncertain: bool,
    pub reason: Option<String>,
    pub confidence: f32,
    pub before_bbox: Option<[f32; 4]>,
    pub after_bbox: Option<[f32; 4]>,
    pub displacement: Option<f32>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ComparisonSummary {
    pub verdict: String,
    pub before_gift_count: usize,
    pub after_gift_count: usize,
    pub delta: i32,
    pub count_changed: bool,
    pub has_uncertainty: bool,
    pub abstained: bool,
    pub change_counts: std::collections::BTreeMap<String, usize>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Comparison {
    pub observations: PairObservations,
    pub summary: ComparisonSummary,
    pub comparisons: Vec<ComparisonObject>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PairObservations {
    pub before: ObservationSummary,
    pub after: ObservationSummary,
}

pub fn compare_observations(before: &Observation, after: &Observation) -> Comparison {
    let observations = PairObservations {
        before: before.summary.clone(),
        after: after.summary.clone(),
    };

    let mut change_counts = std::collections::BTreeMap::new();
    let insufficient = before.summary.quality.status == "insufficient_evidence"
        || after.summary.quality.status == "insufficient_evidence";

    if insufficient {
        // Abstain explicitly: do not guess changes from an unusable view.
        change_counts.insert("insufficient_evidence".to_string(), 1);
        let mut reasons = before.summary.quality.reasons.clone();
        reasons.extend(after.summary.quality.reasons.iter().cloned());
        reasons.sort();
        reasons.dedup();
        let summary = ComparisonSummary {
            verdict: "insufficient_evidence".to_string(),
            before_gift_count: before.summary.gift_count,
            after_gift_count: after.summary.gift_count,
            delta: after.summary.gift_count as i32 - before.summary.gift_count as i32,
            count_changed: false,
            has_uncertainty: true,
            abstained: true,
            change_counts,
        };
        return Comparison {
            observations,
            summary,
            comparisons: vec![ComparisonObject {
                status: "insufficient_evidence".to_string(),
                class: "view".to_string(),
                uncertain: true,
                reason: Some(format!("quality gate: {}", reasons.join(","))),
                confidence: 0.0,
                before_bbox: None,
                after_bbox: None,
                displacement: None,
            }],
        };
    }

    let before_gifts = before.gifts();
    let after_gifts = after.gifts();

    // Candidate pairs of the same class, greedily matched from nearest to
    // farthest. Scenes have a handful of gifts; greedy nearest is stable and
    // avoids an opaque dependency.
    let mut candidates: Vec<(f32, usize, usize)> = Vec::new();
    for (i, a) in before_gifts.iter().enumerate() {
        for (j, b) in after_gifts.iter().enumerate() {
            if a.class != b.class {
                continue;
            }
            let dist = center_distance(a, b);
            if dist <= MATCH_DISTANCE {
                candidates.push((dist, i, j));
            }
        }
    }
    candidates.sort_by(|x, y| x.0.partial_cmp(&y.0).unwrap_or(std::cmp::Ordering::Equal));

    let mut before_used = vec![false; before_gifts.len()];
    let mut after_used = vec![false; after_gifts.len()];
    let mut pairs: Vec<(usize, usize, f32)> = Vec::new();
    for (dist, i, j) in candidates {
        if before_used[i] || after_used[j] {
            continue;
        }
        before_used[i] = true;
        after_used[j] = true;
        pairs.push((i, j, dist));
    }

    let mut comparisons: Vec<ComparisonObject> = Vec::new();
    for (i, j, dist) in pairs {
        let a = &before_gifts[i];
        let b = &after_gifts[j];
        let iou = bbox_iou(a.bbox, b.bbox);
        let (status, uncertain, reason) = if a.partial || b.partial {
            (
                "partially_obscured",
                true,
                Some("gift is partially obscured by an occluder".to_string()),
            )
        } else if dist > REARRANGE_DISTANCE || iou < REARRANGE_MIN_IOU {
            ("rearranged", false, None)
        } else {
            ("present", false, None)
        };
        comparisons.push(ComparisonObject {
            status: status.to_string(),
            class: a.class.clone(),
            uncertain,
            reason,
            confidence: a.confidence.min(b.confidence),
            before_bbox: Some(a.bbox),
            after_bbox: Some(b.bbox),
            displacement: Some(dist),
        });
    }

    for (i, a) in before_gifts.iter().enumerate() {
        if before_used[i] {
            continue;
        }
        let coverage = after.occluder_coverage(a.bbox);
        let (status, uncertain, reason) = if coverage >= OCCLUDER_AMBIGUITY_COVERAGE {
            (
                "partially_obscured",
                true,
                Some(format!(
                    "previous gift location is covered by occluder ({coverage:.2}); cannot confirm removal"
                )),
            )
        } else {
            ("removed", false, None)
        };
        comparisons.push(ComparisonObject {
            status: status.to_string(),
            class: a.class.clone(),
            uncertain,
            reason,
            confidence: a.confidence,
            before_bbox: Some(a.bbox),
            after_bbox: None,
            displacement: None,
        });
    }

    for (j, b) in after_gifts.iter().enumerate() {
        if after_used[j] {
            continue;
        }
        let coverage = before.occluder_coverage(b.bbox);
        let (status, uncertain, reason) = if coverage >= OCCLUDER_AMBIGUITY_COVERAGE {
            (
                "uncertain",
                true,
                Some(format!(
                    "gift appears where the earlier view was occluded ({coverage:.2}); cannot confirm addition"
                )),
            )
        } else if b.partial {
            (
                "partially_obscured",
                true,
                Some("newly visible gift is partially obscured".to_string()),
            )
        } else {
            ("added", false, None)
        };
        comparisons.push(ComparisonObject {
            status: status.to_string(),
            class: b.class.clone(),
            uncertain,
            reason,
            confidence: b.confidence,
            before_bbox: None,
            after_bbox: Some(b.bbox),
            displacement: None,
        });
    }

    comparisons.sort_by(|a, b| {
        let ax = a.after_bbox.or(a.before_bbox).map(|b| b[0]).unwrap_or(0.0);
        let bx = b.after_bbox.or(b.before_bbox).map(|b| b[0]).unwrap_or(0.0);
        ax.partial_cmp(&bx).unwrap_or(std::cmp::Ordering::Equal)
    });

    for c in &comparisons {
        *change_counts.entry(c.status.clone()).or_insert(0) += 1;
    }

    let certain_change = comparisons
        .iter()
        .any(|c| !c.uncertain && matches!(c.status.as_str(), "added" | "removed" | "rearranged"));
    let has_uncertainty = comparisons
        .iter()
        .any(|c| c.uncertain || matches!(c.status.as_str(), "uncertain" | "partially_obscured"));
    let verdict = if certain_change {
        "changed"
    } else if has_uncertainty {
        "uncertain"
    } else {
        "unchanged"
    };
    let abstained = verdict == "uncertain";
    let delta = after.summary.gift_count as i32 - before.summary.gift_count as i32;

    Comparison {
        observations,
        summary: ComparisonSummary {
            verdict: verdict.to_string(),
            before_gift_count: before.summary.gift_count,
            after_gift_count: after.summary.gift_count,
            delta,
            count_changed: delta != 0,
            has_uncertainty,
            abstained,
            change_counts,
        },
        comparisons,
    }
}

fn center_distance(a: &Detection, b: &Detection) -> f32 {
    let dx = a.centroid[0] - b.centroid[0];
    let dy = a.centroid[1] - b.centroid[1];
    (dx * dx + dy * dy).sqrt()
}

fn bbox_iou(a: [f32; 4], b: [f32; 4]) -> f32 {
    let ax0 = a[0];
    let ay0 = a[1];
    let ax1 = a[0] + a[2];
    let ay1 = a[1] + a[3];
    let bx0 = b[0];
    let by0 = b[1];
    let bx1 = b[0] + b[2];
    let by1 = b[1] + b[3];
    let iw = (ax1.min(bx1) - ax0.max(bx0)).max(0.0);
    let ih = (ay1.min(by1) - ay0.max(by0)).max(0.0);
    let intersection = iw * ih;
    let union = a[2] * a[3] + b[2] * b[3] - intersection;
    if union <= 0.0 {
        0.0
    } else {
        intersection / union
    }
}
