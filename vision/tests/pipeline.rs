use std::collections::BTreeMap;
use std::path::PathBuf;

use clawcopter_vision::report::InspectionReport;
use clawcopter_vision::{compare_observations, detect_observation, EvaluationMode, FixtureModel};
use serde_json::Value;

fn root() -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR"))
}

#[test]
fn heldout_fixture_pairs_match_expected_verdicts_and_changes() {
    let root = root();
    let model = FixtureModel::load(&root.join("models/tiny_fixture.onnx")).expect("load model");
    assert!(model.meta.generated_fixture);
    assert_eq!(model.meta.score_type, "cosine_similarity");

    let manifest_path = root.join("fixtures/heldout/manifest.json");
    let manifest: Value =
        serde_json::from_str(&std::fs::read_to_string(&manifest_path).unwrap()).unwrap();
    let pairs = manifest["pairs"].as_array().unwrap();
    assert!(!pairs.is_empty());

    for pair in pairs {
        let id = pair["id"].as_str().unwrap();
        let before_path = root
            .join("fixtures/heldout")
            .join(pair["before"].as_str().unwrap());
        let after_path = root
            .join("fixtures/heldout")
            .join(pair["after"].as_str().unwrap());

        let before = detect_observation(&model, &before_path).expect("detect before");
        let after = detect_observation(&model, &after_path).expect("detect after");
        let comparison = compare_observations(&before, &after);
        let report = InspectionReport::new(&model.meta, comparison, EvaluationMode::Fixture)
            .expect("fixture report");
        let serialized = serde_json::to_value(&report).expect("serialize report");

        let expected_verdict = pair["expectedVerdict"].as_str().unwrap();
        assert_eq!(
            serialized["summary"]["verdict"].as_str().unwrap(),
            expected_verdict,
            "verdict mismatch for {id}"
        );
        assert_eq!(serialized["schema"], "clawcopter.vision.inspection.v1");
        assert_eq!(serialized["evidence"]["generatedFixtureModel"], true);

        if expected_verdict == "insufficient_evidence" {
            assert_eq!(
                serialized["summary"]["abstained"], true,
                "must abstain for {id}"
            );
            let reasons = serialized["observations"]["before"]["quality"]["reasons"]
                .as_array()
                .unwrap()
                .len()
                + serialized["observations"]["after"]["quality"]["reasons"]
                    .as_array()
                    .unwrap()
                    .len();
            assert!(reasons > 0, "abstention needs a reason for {id}");
            continue;
        }

        let expected_changes: BTreeMap<String, usize> = pair["expectedChanges"]
            .as_array()
            .unwrap()
            .iter()
            .fold(BTreeMap::new(), |mut acc, change| {
                *acc.entry(change["type"].as_str().unwrap().to_string())
                    .or_insert(0) += 1;
                acc
            });
        let predicted_changes: BTreeMap<String, usize> = report
            .comparison
            .comparisons
            .iter()
            .filter(|c| c.status != "present")
            .fold(BTreeMap::new(), |mut acc, c| {
                *acc.entry(c.status.clone()).or_insert(0) += 1;
                acc
            });
        assert_eq!(
            predicted_changes, expected_changes,
            "changes mismatch for {id}"
        );
        assert_eq!(
            report.comparison.summary.before_gift_count,
            pair["beforeVisibleGiftCount"].as_u64().unwrap() as usize,
            "before count mismatch for {id}"
        );
        assert_eq!(
            report.comparison.summary.after_gift_count,
            pair["afterVisibleGiftCount"].as_u64().unwrap() as usize,
            "after count mismatch for {id}"
        );
        assert_eq!(
            report.comparison.observations.before.gift_visibility,
            pair["expectedBeforeVisibility"].as_str().unwrap(),
            "before visibility mismatch for {id}"
        );
        assert_eq!(
            report.comparison.observations.after.gift_visibility,
            pair["expectedAfterVisibility"].as_str().unwrap(),
            "after visibility mismatch for {id}"
        );
    }
}

#[test]
fn report_labels_fixture_evidence_and_never_mentions_private_footage_as_used() {
    let root = root();
    let model = FixtureModel::load(&root.join("models/tiny_fixture.onnx")).unwrap();
    let before = detect_observation(
        &model,
        &root.join("fixtures/dev/dev_00_unchanged_before.png"),
    )
    .unwrap();
    let after = detect_observation(
        &model,
        &root.join("fixtures/dev/dev_00_unchanged_after.png"),
    )
    .unwrap();
    let report = InspectionReport::new(
        &model.meta,
        compare_observations(&before, &after),
        EvaluationMode::Fixture,
    )
    .expect("fixture report");
    assert_eq!(report.evidence.kind, "synthetic_fixture");
    assert!(report.evidence.generated_fixture_model);
    assert!(report
        .limitations
        .iter()
        .any(|line| line.contains("No real ASC-2680 footage")));
    assert!(report
        .limitations
        .iter()
        .any(|line| line.contains("not a trained detector")));
}
