"""Canonical validation for specification execution contracts."""

from collections.abc import Mapping


def validate_execution_contract(metadata_json: Mapping[str, object] | None) -> dict:
    metadata = metadata_json or {}
    if not isinstance(metadata, dict):
        raise ValueError("Specification metadata_json must be an object")
    if "execution_contract" not in metadata:
        return {}
    contract = metadata["execution_contract"]
    if not isinstance(contract, dict):
        raise ValueError("execution_contract must be an object")

    expected_task_count = contract.get("expected_task_count")
    if expected_task_count is not None and (
        type(expected_task_count) is not int or expected_task_count < 1
    ):
        raise ValueError("Invalid expected_task_count in specification execution contract")

    expected_final_test_count = contract.get("expected_final_test_count")
    if expected_final_test_count is not None and (
        type(expected_final_test_count) is not int or not 0 <= expected_final_test_count <= 100
    ):
        raise ValueError("Invalid expected_final_test_count in specification execution contract")

    task_tests_only = contract.get("task_tests_only")
    if task_tests_only is not None and type(task_tests_only) is not bool:
        raise ValueError("task_tests_only must be boolean in the approved spec contract")
    if expected_final_test_count and task_tests_only is True:
        raise ValueError("Final test count conflicts with task_tests_only")

    if "tasks_independent" in contract:
        tasks_independent = contract["tasks_independent"]
    else:
        tasks_independent = None
    if "tasks_independent" in contract and type(tasks_independent) is not bool:
        raise ValueError(
            "tasks_independent must be boolean in the specification execution contract"
        )
    return contract


def tasks_independent(metadata_json: Mapping[str, object] | None) -> bool:
    contract = validate_execution_contract(metadata_json)
    return contract.get("tasks_independent") is True
