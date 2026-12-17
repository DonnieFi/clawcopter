use std::path::PathBuf;

use clawcopter_vision::{evaluate_ordered_images, EvaluationMode};

fn root() -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR"))
}

fn fixture_model() -> PathBuf {
    root().join("models/tiny_fixture.onnx")
}

fn dev_image(name: &str) -> PathBuf {
    root().join("fixtures/dev").join(name)
}

#[test]
fn fixture_model_rejected_without_fixture_mode() {
    let before = dev_image("dev_00_unchanged_before.png");
    let after = dev_image("dev_00_unchanged_after.png");
    let err = evaluate_ordered_images(
        &fixture_model(),
        [&before, &after],
        EvaluationMode::Photographic,
    )
    .expect_err("generated fixture model must not emit a photographic report");
    let text = err.to_string();
    assert!(
        text.contains("generatedFixture=true"),
        "unexpected error: {text}"
    );
    assert!(text.contains("fixture mode"), "unexpected error: {text}");
}

#[test]
fn fixture_mode_labels_synthetic_and_not_photographic_recognition() {
    let before = dev_image("dev_00_unchanged_before.png");
    let after = dev_image("dev_00_unchanged_after.png");
    let report =
        evaluate_ordered_images(&fixture_model(), [&before, &after], EvaluationMode::Fixture)
            .expect("fixture-mode evaluation");
    let json = serde_json::to_value(&report).expect("serialize report");
    assert_eq!(json["evidence"]["scope"], "synthetic-fixture");
    assert_eq!(json["evidence"]["kind"], "synthetic_fixture");
    assert_eq!(json["evidence"]["generatedFixtureModel"], true);
    assert!(
        json["evidence"]["note"]
            .as_str()
            .unwrap()
            .contains("not photographic recognition"),
        "fixture note must disclaim photographic recognition"
    );
}

#[test]
fn missing_image_fails() {
    let before = dev_image("does_not_exist_before.png");
    let after = dev_image("dev_00_unchanged_after.png");
    let err = evaluate_ordered_images(&fixture_model(), [&before, &after], EvaluationMode::Fixture)
        .expect_err("missing image must fail");
    let text = err.to_string();
    assert!(
        text.contains("does_not_exist_before.png"),
        "unexpected error: {text}"
    );
}

#[test]
fn fixture_evidence_does_not_claim_real_gift_recognition() {
    let before = dev_image("dev_00_unchanged_before.png");
    let after = dev_image("dev_00_unchanged_after.png");
    let report =
        evaluate_ordered_images(&fixture_model(), [&before, &after], EvaluationMode::Fixture)
            .expect("fixture-mode evaluation");
    assert_ne!(report.evidence.scope, "photographic-observation");
    assert_eq!(report.evidence.scope, "synthetic-fixture");
    assert!(report
        .evidence
        .note
        .contains("not photographic recognition"));
    assert!(report
        .limitations
        .iter()
        .any(|line| line.contains("not photographic recognition")));
}
