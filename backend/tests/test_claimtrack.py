import os
import tempfile
import uuid
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from moto import mock_aws

# Use an isolated database even when the developer has DATABASE_URL set.
sandbox = tempfile.TemporaryDirectory()
os.environ["DATA_DIR"] = sandbox.name
os.environ["DATABASE_URL"] = os.getenv(
    "TEST_DATABASE_URL", "sqlite:///" + sandbox.name + "/test.db"
)
password = uuid.uuid4().hex
os.environ.update(
    SEED_DEMO="1", DEMO_PASSWORD=password, COOKIE_SECURE="false", S3_BUCKET=""
)
from app.main import app
from app import receipts

img = (Path(__file__).resolve().parents[2] / "docs/sample-receipt.jpg").read_bytes()


@pytest.fixture(scope="session", autouse=True)
def startup():
    with TestClient(app):
        yield


def client(alias="employee", mobile=False):
    c = TestClient(app)
    r = c.post(
        "/api/mobile-login" if mobile else "/api/login",
        json=dict(email=alias + "@claimtrack.test", password=password),
    )
    assert r.status_code == 200, r.text
    if mobile:
        c.headers["Authorization"] = "Bearer " + r.json()["token"]
    return c


def send(c, draft=None, amount=156050, image=img):
    import json

    payload = dict(
        merchant="Harbour Cafe",
        amount_paise=amount,
        category="Meals",
        spent_on="2026-06-25",
        draft_id=draft or str(uuid.uuid4()),
    )
    return c.post(
        "/api/claims",
        data={"payload": json.dumps(payload)},
        files={"receipt": ("scan.jpg", image, "image/jpeg")},
    )


def test_login_and_logout():
    c = TestClient(app)
    assert c.get("/api/claims").status_code == 401
    assert (
        c.post(
            "/api/login",
            json={"email": "employee@claimtrack.test", "password": "wrong"},
        ).status_code
        == 401
    )
    for mode in (True, False):
        c = client(mobile=mode)
        assert c.get("/api/me").json()["role"] == "employee"
        c.post("/api/logout")
        assert c.get("/api/me").status_code == 401


def test_real_ocr_and_validation():
    c = client()
    fields = c.post("/api/scan", files={"receipt": ("scan.jpg", img)}).json()
    assert fields == dict(
        merchant="Harbour Cafe", amount_paise=156050, spent_on="2026-06-25"
    )
    assert send(c, amount=0).status_code == 422
    assert send(c, image=b"not a photo").status_code == 422
    assert send(c, image=bytes(6 * 1024 * 1024 + 1)).status_code == 413


def test_retry_and_roles():
    a, other, m = client(mobile=True), client("isha"), client("manager")
    draft = str(uuid.uuid4())
    first = send(a, draft).json()
    url = "/api/claims/" + str(first["id"])
    assert send(a, draft).json()["id"] == first["id"]
    assert send(a, draft, 200).status_code == 409
    assert send(m).status_code == 403
    assert other.get(url + "/receipt").status_code == 404
    assert other.get(url).status_code == 404
    assert first["id"] not in {v["id"] for v in other.get("/api/claims").json()}
    assert m.get(url + "/receipt").headers["content-type"] == "image/jpeg"
    assert a.post(url + "/decision", json={"status": "approved"}).status_code == 403
    assert m.post(url + "/decision", json={"status": "rejected"}).status_code == 422
    assert (
        m.post(
            url + "/decision", json={"status": "rejected", "comment": "No item details"}
        ).status_code
        == 200
    )
    assert m.post(url + "/decision", json={"status": "approved"}).status_code == 409
    assert [e["status"] for e in a.get(url).json()["events"]] == [
        "submitted",
        "rejected",
    ]


def test_concurrent_submissions_and_reviews():
    draft = str(uuid.uuid4())
    workers = [client(), client()]
    with ThreadPoolExecutor(max_workers=2) as pool:
        results = list(pool.map(lambda c: send(c, draft), workers))
        assert all(r.status_code == 200 for r in results)
        assert results[0].json()["id"] == results[1].json()["id"]
        url = "/api/claims/" + str(results[0].json()["id"])
        ms = [client("manager"), client("manager")]

        def review(i):
            return ms[i].post(
                url + "/decision",
                json={"status": ["approved", "rejected"][i], "comment": "Review"},
            )

        assert sorted(r.status_code for r in pool.map(review, [0, 1])) == [200, 409]
    assert len(workers[0].get(url).json()["events"]) == 2


@mock_aws
def test_s3(monkeypatch):
    monkeypatch.setattr(receipts, "BUCKET", "synthetic-claimtrack-test")
    monkeypatch.setenv("AWS_REGION", "us-east-1")
    receipts.s3.cache_clear()
    bucket = receipts.s3()
    bucket.create_bucket(Bucket=receipts.BUCKET)
    employee = client()
    claim = send(employee).json()
    key = bucket.list_objects_v2(Bucket=receipts.BUCKET)["Contents"][0]["Key"]
    assert (
        bucket.head_object(Bucket=receipts.BUCKET, Key=key)["ServerSideEncryption"]
        == "AES256"
    )
    url = "/api/claims/" + str(claim["id"]) + "/receipt"
    assert employee.get(url).content[:2] == b"\xff\xd8"
    assert client("neel").get(url).status_code == 404
    receipts.s3.cache_clear()
