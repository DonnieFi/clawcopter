use serde::Serialize;

use crate::compare::Comparison;
use crate::model::ModelMeta;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct EvidenceLabel {
    pub kind: String,
    pub generated_fixture_model: bool,
    pub model_origin: String,
    pub note: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct InspectionReport {
    pub schema: String,
    pub model: String,
    pub evidence: EvidenceLabel,
    #[serde(flatten)]
    pub comparison: Comparison,
    pub limitations: Vec<String>,
}

impl InspectionReport {
    pub fn new(meta: &ModelMeta, comparison: Comparison) -> Self {
        let kind = if meta.generated_fixture {
            "synthetic_fixture".to_string()
        } else {
            "local_onnx_observation".to_string()
        };
        let note = if meta.generated_fixture {
            "Synthetic fixtures with a generated ONNX colour-prototype model. \
             This demonstrates pipeline behaviour, not real gift recognition."
                .to_string()
        } else {
            "Detections come from a local ONNX model; verify model and data licenses before distribution."
                .to_string()
        };
        let mut limitations = vec![
            "No real ASC-2680 footage or live camera frames were used.".to_string(),
            "Detector thresholds are calibrated for the synthetic fixture domain.".to_string(),
        ];
        if meta.generated_fixture {
            limitations.push(
                "The generated fixture model is not a trained detector and must be replaced with a licensed model for real observations."
                    .to_string(),
            );
        }
        InspectionReport {
            schema: "clawcopter.vision.inspection.v1".to_string(),
            model: meta.model.clone(),
            evidence: EvidenceLabel {
                kind,
                generated_fixture_model: meta.generated_fixture,
                model_origin: meta.weight_origin.clone(),
                note,
            },
            comparison,
            limitations,
        }
    }
}
