#!/usr/bin/env python3
"""Train and evaluate a time-aware supervisor task on-time classifier.

The data in this project is synthetic demonstration data. Candidate models are
selected on an earlier chronological validation window. The final test window
is kept untouched until after model selection, avoiding selection on test data.
Only features known at assignment time are used.
"""
from __future__ import annotations

import json
import sys
from datetime import datetime, timezone
from pathlib import Path

try:
    import joblib
    import numpy as np
    import pandas as pd
    import sklearn
    from sklearn.compose import ColumnTransformer
    from sklearn.ensemble import GradientBoostingClassifier, RandomForestClassifier
    from sklearn.impute import SimpleImputer
    from sklearn.linear_model import LogisticRegression
    from sklearn.metrics import (
        accuracy_score,
        balanced_accuracy_score,
        confusion_matrix,
        f1_score,
        precision_score,
        recall_score,
        roc_auc_score,
    )
    from sklearn.pipeline import Pipeline
    from sklearn.preprocessing import OneHotEncoder, StandardScaler
except ImportError as exc:
    print("Missing ML dependency:", exc)
    print("Install them with: python -m pip install -r requirements-ml.txt")
    sys.exit(1)

ROOT = Path(__file__).resolve().parents[1]
INPUT = ROOT / "data" / "supervisor_task_performance.csv"
ARTIFACTS = ROOT / "ml_artifacts"
PUBLIC = ROOT / "public"
REPORT_PATH = PUBLIC / "supervisor_ml_report.json"
PREDICTIONS_PATH = ARTIFACTS / "supervisor_task_predictions_test.csv"
MODEL_PATH = ARTIFACTS / "supervisor_on_time_model.joblib"
RANDOM_STATE = 42

CATEGORICAL_FEATURES = ["line_code", "task_type", "priority", "assigned_weekday"]
NUMERIC_FEATURES = [
    "planned_hours",
    "team_size",
    "worker_absence_rate",
    "historical_team_efficiency",
    "historical_team_dhu",
    "supervisor_tenure_months",
    "supervisor_prior_on_time_rate",
    "assignment_backlog",
    "order_urgency_days",
    "assigned_month",
    "planned_due_window_hours",
]
FEATURES = CATEGORICAL_FEATURES + NUMERIC_FEATURES
TARGET = "completed_on_time"


def make_pipeline(estimator, scale_numeric: bool = False) -> Pipeline:
    numeric_steps = [("imputer", SimpleImputer(strategy="median"))]
    if scale_numeric:
        numeric_steps.append(("scale", StandardScaler()))
    numeric = Pipeline(numeric_steps)
    categorical = Pipeline([
        ("imputer", SimpleImputer(strategy="most_frequent")),
        ("onehot", OneHotEncoder(handle_unknown="ignore")),
    ])
    preprocess = ColumnTransformer([
        ("numeric", numeric, NUMERIC_FEATURES),
        ("categorical", categorical, CATEGORICAL_FEATURES),
    ])
    return Pipeline([("preprocess", preprocess), ("model", estimator)])


def calculate_metrics(name: str, y_true, probabilities) -> dict:
    predictions = (probabilities >= 0.5).astype(int)
    return {
        "model": name,
        "accuracy": float(accuracy_score(y_true, predictions)),
        "balanced_accuracy": float(balanced_accuracy_score(y_true, predictions)),
        "precision": float(precision_score(y_true, predictions, zero_division=0)),
        "recall": float(recall_score(y_true, predictions, zero_division=0)),
        "f1": float(f1_score(y_true, predictions, zero_division=0)),
        "roc_auc": float(roc_auc_score(y_true, probabilities)) if len(np.unique(y_true)) > 1 else None,
        "confusion_matrix": confusion_matrix(y_true, predictions, labels=[0, 1]).tolist(),
    }


def feature_signals(fitted_pipeline: Pipeline, limit: int = 12):
    preprocessor = fitted_pipeline.named_steps["preprocess"]
    estimator = fitted_pipeline.named_steps["model"]
    names = preprocessor.get_feature_names_out()
    if hasattr(estimator, "feature_importances_"):
        signed = estimator.feature_importances_
        values = signed
        kind = "tree_feature_importance"
    elif hasattr(estimator, "coef_"):
        signed = estimator.coef_[0]
        values = np.abs(signed)
        kind = "absolute_standardized_coefficient"
    else:
        return [], "unavailable"
    order = np.argsort(values)[::-1][:limit]
    output = []
    for index in order:
        name = str(names[index]).replace("numeric__", "").replace("categorical__", "")
        output.append({
            "feature": name,
            "importance": float(values[index]),
            "direction": "positive" if signed[index] >= 0 else "negative",
        })
    return output, kind


def chronological_cut(data: pd.DataFrame, fraction: float) -> tuple[pd.DataFrame, pd.DataFrame, pd.Timestamp]:
    dates = sorted(data["assigned_date_parsed"].dt.normalize().unique())
    if len(dates) < 10:
        raise ValueError("Not enough distinct assignment dates for chronological validation and test splits.")
    index = max(1, min(int(len(dates) * fraction), len(dates) - 1))
    cutoff = pd.Timestamp(dates[index])
    earlier = data.loc[data["assigned_date_parsed"].dt.normalize() < cutoff].copy()
    later = data.loc[data["assigned_date_parsed"].dt.normalize() >= cutoff].copy()
    return earlier, later, cutoff


def main() -> int:
    if not INPUT.exists():
        print(f"Cannot find {INPUT.relative_to(ROOT)}")
        return 1

    data = pd.read_csv(INPUT)
    source_features = [
        "line_code", "task_type", "priority", "planned_hours", "team_size",
        "worker_absence_rate", "historical_team_efficiency", "historical_team_dhu",
        "supervisor_tenure_months", "supervisor_prior_on_time_rate",
        "assignment_backlog", "order_urgency_days",
    ]
    required = set(source_features + [TARGET, "status", "assigned_date", "due_date", "task_id", "supervisor_id"])
    missing = sorted(required - set(data.columns))
    if missing:
        print("Dataset is missing required columns:", ", ".join(missing))
        return 1

    original_rows = len(data)
    data["status"] = data["status"].astype(str).str.lower().str.strip()
    data = data.loc[data["status"].eq("completed")].copy()
    data[TARGET] = data[TARGET].astype(str).str.lower().map({"true": 1, "false": 0, "1": 1, "0": 0})
    data["assigned_date_parsed"] = pd.to_datetime(data["assigned_date"], errors="coerce")
    due = pd.to_datetime(data["due_date"], errors="coerce")
    data = data.dropna(subset=[TARGET, "assigned_date_parsed", "due_date", *source_features])
    data[TARGET] = data[TARGET].astype(int)
    data["assigned_weekday"] = data["assigned_date_parsed"].dt.day_name()
    data["assigned_month"] = data["assigned_date_parsed"].dt.month.astype(float)
    data["planned_due_window_hours"] = (
        (due.loc[data.index] - data["assigned_date_parsed"]).dt.total_seconds() / 3600
    ).clip(lower=0)
    data = data.dropna(subset=["planned_due_window_hours"])

    # Final test is the latest 20% of assignment dates and is not used to pick a model.
    training_period, test, test_cutoff = chronological_cut(data, 0.80)
    # Validation is the latest 20% within the earlier training period.
    fit_period, validation, validation_cutoff = chronological_cut(training_period, 0.80)
    if min(len(fit_period), len(validation), len(test)) == 0:
        print("Chronological split produced an empty fit, validation or test segment.")
        return 1
    for name, split in (("fit", fit_period), ("validation", validation), ("test", test)):
        if split[TARGET].nunique() < 2:
            print(f"The chronological {name} split does not contain both target classes.")
            return 1

    x_fit, y_fit = fit_period[FEATURES], fit_period[TARGET]
    x_val, y_val = validation[FEATURES], validation[TARGET]
    x_train, y_train = training_period[FEATURES], training_period[TARGET]
    x_test, y_test = test[FEATURES], test[TARGET]

    candidates = [
        ("Logistic Regression", make_pipeline(LogisticRegression(
            max_iter=3000, class_weight="balanced", random_state=RANDOM_STATE
        ), scale_numeric=True)),
        ("Random Forest", make_pipeline(RandomForestClassifier(
            n_estimators=500,
            min_samples_leaf=4,
            max_features="sqrt",
            class_weight="balanced_subsample",
            random_state=RANDOM_STATE,
            n_jobs=-1,
        ))),
        ("Gradient Boosting", make_pipeline(GradientBoostingClassifier(
            n_estimators=150,
            learning_rate=0.03,
            max_depth=2,
            random_state=RANDOM_STATE,
        ))),
    ]

    validation_results = []
    validation_models = []
    for name, pipeline in candidates:
        pipeline.fit(x_fit, y_fit)
        val_probabilities = pipeline.predict_proba(x_val)[:, 1]
        metrics = calculate_metrics(name, y_val, val_probabilities)
        validation_results.append(metrics)
        validation_models.append((name, pipeline, metrics))
        auc_text = "n/a" if metrics["roc_auc"] is None else f"{metrics['roc_auc']:.3f}"
        print(
            f"Validation {name}: ROC-AUC={auc_text}, "
            f"F1={metrics['f1']:.3f}, accuracy={metrics['accuracy']:.3f}"
        )

    # Select using validation ROC-AUC, then F1 and balanced accuracy as tie-breakers.
    selected_name, _, selected_validation_metrics = max(
        validation_models,
        key=lambda item: (
            -1 if item[2]["roc_auc"] is None else item[2]["roc_auc"],
            item[2]["f1"],
            item[2]["balanced_accuracy"],
        ),
    )

    # Evaluate the selected algorithm once on the untouched future test period.
    selected_factory = dict(candidates)[selected_name]
    holdout_model = selected_factory
    holdout_model.fit(x_train, y_train)
    test_probabilities = holdout_model.predict_proba(x_test)[:, 1]
    test_metrics = calculate_metrics(selected_name, y_test, test_probabilities)
    test_predictions = (test_probabilities >= 0.5).astype(int)

    # Refit the same selected model on all labelled records for future dashboard inference.
    final_model = dict(candidates)[selected_name]
    final_model.fit(data[FEATURES], data[TARGET])

    ARTIFACTS.mkdir(parents=True, exist_ok=True)
    PUBLIC.mkdir(parents=True, exist_ok=True)
    joblib.dump(final_model, MODEL_PATH)

    test_output = test[["task_id", "supervisor_id", "assigned_date"]].copy()
    test_output["actual_completed_on_time"] = y_test.to_numpy().astype(int)
    test_output["predicted_on_time_probability"] = test_probabilities.astype(float)
    test_output["predicted_completed_on_time"] = test_predictions.astype(int)
    test_output["prediction_band_demo_only"] = pd.cut(
        test_probabilities,
        bins=[-0.001, 0.40, 0.65, 1.001],
        labels=["higher_risk", "medium_risk", "lower_risk"],
    ).astype(str)
    test_output.to_csv(PREDICTIONS_PATH, index=False)

    holdout = test_output.groupby("supervisor_id", as_index=False).agg(
        test_tasks=("task_id", "count"),
        observed_on_time_rate=("actual_completed_on_time", "mean"),
        mean_predicted_on_time_probability=("predicted_on_time_probability", "mean"),
    )
    supervisor_holdout = [{
        "supervisor_id": str(row.supervisor_id),
        "test_tasks": int(row.test_tasks),
        "observed_on_time_rate": float(row.observed_on_time_rate),
        "mean_predicted_on_time_probability": float(row.mean_predicted_on_time_probability),
    } for row in holdout.itertuples(index=False)]

    signals, signal_kind = feature_signals(final_model)
    baseline_accuracy = float(max(y_test.mean(), 1 - y_test.mean()))
    baseline_validation_accuracy = float(max(y_val.mean(), 1 - y_val.mean()))
    accuracy_difference = float(test_metrics["accuracy"] - baseline_accuracy)
    report = {
        "trained": True,
        "synthetic_data": True,
        "generated_at_utc": datetime.now(timezone.utc).isoformat(),
        "scikit_learn_version": sklearn.__version__,
        "selected_model": selected_name,
        "model_selection_metric": "chronological validation ROC-AUC",
        "target": TARGET,
        "metrics": test_metrics,
        "validation_metrics": selected_validation_metrics,
        "candidate_results": validation_results,
        "candidate_results_split": "chronological validation",
        "baseline_majority_accuracy": baseline_accuracy,
        "baseline_validation_accuracy": baseline_validation_accuracy,
        "accuracy_difference_vs_test_baseline": accuracy_difference,
        "test_beats_majority_baseline": bool(test_metrics["accuracy"] > baseline_accuracy),
        "fit_rows": int(len(fit_period)),
        "validation_rows": int(len(validation)),
        "train_rows": int(len(training_period)),
        "test_rows": int(len(test)),
        "labelled_rows_used": int(len(data)),
        "in_progress_rows_excluded": int(original_rows - len(data)),
        "validation_train_end_date": str(fit_period["assigned_date_parsed"].max().date()),
        "validation_start_date": str(validation["assigned_date_parsed"].min().date()),
        "train_end_date": str(training_period["assigned_date_parsed"].max().date()),
        "test_start_date": str(test["assigned_date_parsed"].min().date()),
        "feature_signals": signals,
        "feature_signal_type": signal_kind,
        "supervisor_holdout": supervisor_holdout,
        "feature_columns": FEATURES,
        "excluded_post_assignment_columns": [
            "status", "completed_at", "actual_completion_hours", "completion_delay_hours",
            "target_achievement_rate", "quality_acceptance_rate", "completed_on_time",
        ],
        "warning": (
            "Synthetic proof-of-concept only. Model selection uses an earlier chronological validation period; "
            "the later chronological test period is held out. Scores are still modest and should not be used "
            "for staff ranking, salary, promotion, disciplinary or other employment decisions. "
            "Validate with larger, representative real factory data and human review before operational use."
        ),
    }
    REPORT_PATH.write_text(json.dumps(report, indent=2), encoding="utf-8")

    print("\nSupervisor model training complete.")
    print(f"Selected model: {selected_name} (selected using validation ROC-AUC)")
    print(
        f"Chronological fit/validation/test rows: {len(fit_period)}/{len(validation)}/{len(test)}"
    )
    print(
        f"Validation ROC-AUC: {selected_validation_metrics['roc_auc']:.3f}; "
        f"F1: {selected_validation_metrics['f1']:.3f}; accuracy: {selected_validation_metrics['accuracy']:.3f}"
    )
    print(
        f"Untouched test ROC-AUC: {test_metrics['roc_auc']:.3f}; "
        f"F1: {test_metrics['f1']:.3f}; accuracy: {test_metrics['accuracy']:.3f}"
    )
    print(f"Majority-class test accuracy baseline: {baseline_accuracy:.3f}")
    print(f"Accuracy difference vs baseline: {accuracy_difference:+.3f}")
    print(f"Saved model: {MODEL_PATH.relative_to(ROOT)}")
    print(f"Saved dashboard report: {REPORT_PATH.relative_to(ROOT)}")
    print(f"Saved holdout predictions: {PREDICTIONS_PATH.relative_to(ROOT)}")
    print("Reminder: these scores describe synthetic demonstration data, not real supervisor capability.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
