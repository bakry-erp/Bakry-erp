from __future__ import annotations

from pathlib import Path

import pytest

from desktop.backend.native_sqlite import NativeSQLiteEngine, CLEAN_DATABASE_NAME
from desktop.backend.local_ai import LocalAIEngine

ROOT = Path(__file__).resolve().parents[2]


def _seed_collection_db(engine: NativeSQLiteEngine) -> None:
    engine.dispatch("database-execute", {
        "databaseName": CLEAN_DATABASE_NAME,
        "operations": [
            {"store": "customers", "method": "put", "value": {"id": 981010, "name": "عميل اختبار HF31"}},
            {"store": "sales", "method": "put", "value": {"id": 981001, "invoiceNo": "INV-HF31-981001", "customerId": 981010, "salePrice": 300}},
            {"store": "installments", "method": "put", "value": {"id": 981002, "saleId": 981001, "customerId": 981010, "installmentNumber": 1, "amount": 100, "paidAmount": 0, "status": "pending"}},
        ],
        "options": {"mode": "readwrite"},
    })


def _collection_payload(operation_id: str, new_paid: float, receipt_amount: float, tx_id: int = 981003, *, sale_id: int = 981001, customer_id: int = 981010, receipt_customer_id: int | None = None, installment_id: int = 981002):
    return {
        "databaseName": CLEAN_DATABASE_NAME,
        "payload": {
            "installmentCollection": {"type": "installment-collection-v1", "operationId": operation_id, "installmentIds": [installment_id]},
            "writes": [
                {"store": "installments", "method": "put", "value": {"id": installment_id, "saleId": sale_id, "customerId": customer_id, "installmentNumber": 1, "amount": 100, "paidAmount": new_paid, "status": "partial" if new_paid < 100 else "paid"}},
                {"store": "transactions", "method": "add", "value": {"id": tx_id, "type": "قبض", "category": "قسط شهري", "amount": receipt_amount, "collectionOperationId": operation_id, "installmentId": installment_id, "saleId": sale_id, "customerId": customer_id if receipt_customer_id is None else receipt_customer_id}},
            ],
        },
    }


def _read(engine: NativeSQLiteEngine, store: str, record_id: int):
    return engine.dispatch("database-execute", {"databaseName": CLEAN_DATABASE_NAME, "operations": [{"store": store, "method": "get", "key": record_id}], "options": {"mode": "readonly"}})[0]


def test_hf31_native_collection_allows_partial_and_rejects_duplicate_operation(tmp_path: Path):
    engine = NativeSQLiteEngine(ROOT, tmp_path)
    engine.dispatch("open-clean-database", {})
    _seed_collection_db(engine)

    result = engine.dispatch("database-commit-batch", _collection_payload("hf31-partial-once", 35, 35))
    assert _read(engine, "installments", 981002)["paidAmount"] == 35
    assert _read(engine, "transactions", 981003)["amount"] == 35

    with pytest.raises(RuntimeError, match="سبق اعتماد عملية التحصيل"):
        engine.dispatch("database-commit-batch", _collection_payload("hf31-partial-once", 50, 15, tx_id=981004))
    assert _read(engine, "installments", 981002)["paidAmount"] == 35
    assert _read(engine, "transactions", 981004) is None
    assert _read(engine, "transactions", 981005) is None
    engine.dispatch("close-clean-database", {})


def test_hf31_native_collection_rejects_overpayment_and_rolls_back(tmp_path: Path):
    engine = NativeSQLiteEngine(ROOT, tmp_path)
    engine.dispatch("open-clean-database", {})
    _seed_collection_db(engine)
    with pytest.raises(RuntimeError, match="تجاوز المتبقي"):
        engine.dispatch("database-commit-batch", _collection_payload("hf31-overpay", 101, 101))
    assert _read(engine, "installments", 981002)["paidAmount"] == 0
    assert _read(engine, "transactions", 981003) is None
    engine.dispatch("close-clean-database", {})


def test_hf31_native_collection_rejects_receipt_total_mismatch_and_foreign_customer(tmp_path: Path):
    engine = NativeSQLiteEngine(ROOT, tmp_path)
    engine.dispatch("open-clean-database", {})
    _seed_collection_db(engine)
    with pytest.raises(RuntimeError, match="لا يساوي الزيادة الفعلية"):
        engine.dispatch("database-commit-batch", _collection_payload("hf31-mismatch", 30, 20))
    with pytest.raises(RuntimeError, match="لا يطابق معرف العقد والعميل"):
        engine.dispatch("database-commit-batch", _collection_payload("hf31-foreign", 30, 30, tx_id=981004, receipt_customer_id=999999))
    with pytest.raises(RuntimeError, match="هوية عميل القسط"):
        engine.dispatch("database-commit-batch", _collection_payload("hf31-customer-change", 30, 30, tx_id=981005, customer_id=999999))
    assert _read(engine, "installments", 981002)["paidAmount"] == 0
    assert _read(engine, "transactions", 981003) is None
    assert _read(engine, "transactions", 981004) is None
    assert _read(engine, "transactions", 981005) is None
    engine.dispatch("close-clean-database", {})


def test_hf31_local_ai_never_downloads_or_requires_network(tmp_path: Path):
    engine = LocalAIEngine(tmp_path)
    status = engine.status()
    assert status["configured"] is False
    assert status["networkRequired"] is False
    response = engine.chat("كم عدد الأقساط؟", {"counts": {"installments": 5}})
    assert response["available"] is True
    assert response["engine"] == "rules-only"
    assert "5" in response["answer"]
    assert "لا يتم تنزيل نماذج" in status["note"]


def test_hf31_local_ai_refuses_missing_runner_or_non_gguf_model(tmp_path: Path):
    engine = LocalAIEngine(tmp_path)
    with pytest.raises(ValueError, match="غير موجود"):
        engine.configure(str(tmp_path / "not-found.exe"), str(tmp_path / "model.gguf"))


def test_hf31_native_collection_treats_status_paid_without_amount_as_fully_paid(tmp_path: Path):
    engine = NativeSQLiteEngine(ROOT, tmp_path)
    engine.dispatch("open-clean-database", {})
    _seed_collection_db(engine)
    engine.dispatch("database-execute", {
        "databaseName": CLEAN_DATABASE_NAME,
        "operations": [{"store": "installments", "method": "put", "value": {"id": 981002, "saleId": 981001, "customerId": 981010, "installmentNumber": 1, "amount": 100, "status": "paid"}}],
        "options": {"mode": "readwrite"},
    })
    with pytest.raises(RuntimeError, match="قيمة القسط"):
        engine.dispatch("database-commit-batch", _collection_payload("hf31-already-paid", 50, 50))
    assert _read(engine, "installments", 981002)["status"] == "paid"
    assert _read(engine, "transactions", 981003) is None
    engine.dispatch("close-clean-database", {})
