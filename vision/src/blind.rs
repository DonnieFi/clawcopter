//! Blind-evaluation entry point.
//!
//! Callers provide ordered observation image paths only. This module never
//! reads answer keys, fixture manifests or private footage directories.

use std::path::Path;

use anyhow::Result;

use crate::compare::compare_observations;
use crate::detector::detect_observation;
use crate::model::{EvaluationMode, FixtureModel};
use crate::report::InspectionReport;

/// Evaluate an ordered pair of observation images without consulting any
/// manifest or answer key.
///
/// A model whose metadata declares `generatedFixture: true` is rejected in
/// [`EvaluationMode::Photographic`]; the caller must explicitly pass
/// [`EvaluationMode::Fixture`], whose report is labelled synthetic-fixture
/// evidence and not photographic recognition.
pub fn evaluate_ordered_images(
    model_path: &Path,
    images: [&Path; 2],
    mode: EvaluationMode,
) -> Result<InspectionReport> {
    let model = FixtureModel::load(model_path)?;
    // Gate before touching images so a refused parse never emits a report.
    crate::model::ensure_mode_allows_model(&model.meta, mode)?;
    let before = detect_observation(&model, images[0])?;
    let after = detect_observation(&model, images[1])?;
    let comparison = compare_observations(&before, &after);
    InspectionReport::new(&model.meta, comparison, mode)
}
