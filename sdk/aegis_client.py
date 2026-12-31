"""
AegisHarness v5 — Zero-Dependency Python B2B Client SDK.

Uses only the Python standard library (`urllib.request`, `json`, `hmac`, `hashlib`, `time`)
so any Python ML/FastAPI/enterprise backend can rent AegisHarness with zero pip installs.
"""

from __future__ import annotations

import hashlib
import hmac
import json
import time
import urllib.error
import urllib.parse
import urllib.request
from typing import Any, Dict, Optional


class AegisApiError(RuntimeError):
    def __init__(self, status: int, message: str) -> None:
        super().__init__(f"AegisClient HTTP {status}: {message}")
        self.status = status
        self.body = message


class AegisClient:
    def __init__(
        self,
        base_url: str,
        api_key: Optional[str] = None,
        tenant_id: Optional[str] = None,
        admin_api_key: Optional[str] = None,
        timeout_sec: float = 60.0,
    ) -> None:
        self.base_url = base_url.rstrip("/")
        self.api_key = api_key
        self.tenant_id = tenant_id
        self.admin_api_key = admin_api_key
        self.timeout_sec = timeout_sec

    def set_credentials(
        self,
        api_key: Optional[str] = None,
        tenant_id: Optional[str] = None,
        admin_api_key: Optional[str] = None,
    ) -> None:
        if api_key is not None:
            self.api_key = api_key
        if tenant_id is not None:
            self.tenant_id = tenant_id
        if admin_api_key is not None:
            self.admin_api_key = admin_api_key

    def _headers(self, extra: Optional[Dict[str, str]] = None) -> Dict[str, str]:
        h: Dict[str, str] = {"Content-Type": "application/json"}
        if self.api_key:
            h["x-aegis-api-key"] = self.api_key
        if self.tenant_id:
            h["x-aegis-tenant"] = self.tenant_id
        if self.admin_api_key:
            h["x-aegis-admin-key"] = self.admin_api_key
        if extra:
            h.update(extra)
        return h

    def _request_raw(
        self,
        method: str,
        path: str,
        body: Optional[Any] = None,
        extra_headers: Optional[Dict[str, str]] = None,
    ) -> str:
        url = f"{self.base_url}{path}"
        data_bytes = json.dumps(body).encode("utf-8") if body is not None else None
        req = urllib.request.Request(
            url,
            data=data_bytes,
            headers=self._headers(extra_headers),
            method=method,
        )
        parsed_host = (urllib.parse.urlparse(url).hostname or "").lower()
        opener = (
            urllib.request.build_opener(urllib.request.ProxyHandler({}))
            if parsed_host in ("127.0.0.1", "localhost", "::1")
            else urllib.request.build_opener()
        )
        try:
            with opener.open(req, timeout=self.timeout_sec) as resp:
                return resp.read().decode("utf-8")
        except urllib.error.HTTPError as err:
            err_body = err.read().decode("utf-8", errors="replace")
            raise AegisApiError(err.code, err_body) from err

    def _request_json(
        self,
        method: str,
        path: str,
        body: Optional[Any] = None,
        extra_headers: Optional[Dict[str, str]] = None,
    ) -> Dict[str, Any]:
        raw = self._request_raw(method, path, body=body, extra_headers=extra_headers)
        return json.loads(raw)

    # --- Core Health, Tenants, & Encrypted Write-Only Vault ---

    def health(self) -> Dict[str, Any]:
        return self._request_json("GET", "/v1/health")

    def get_tools_health(self) -> Dict[str, Any]:
        return self._request_json("GET", "/v1/harness/tools")

    def create_tenant(
        self,
        tenant_id: str,
        tenant_name: str,
        plan: str = "enterprise",
        monthly_budget_usd: Optional[float] = None,
        rate_limit_rpm: Optional[int] = None,
    ) -> Dict[str, Any]:
        payload: Dict[str, Any] = {
            "tenantId": tenant_id,
            "tenantName": tenant_name,
            "plan": plan,
        }
        if monthly_budget_usd is not None:
            payload["monthlyBudgetUsd"] = monthly_budget_usd
        if rate_limit_rpm is not None:
            payload["rateLimitRpm"] = rate_limit_rpm
        return self._request_json("POST", "/v1/tenants", payload)

    def store_vault_secret(
        self,
        host: str,
        secret_value: str,
        header_name: str = "Authorization",
    ) -> Dict[str, Any]:
        return self._request_json(
            "POST",
            "/v1/vault/secrets",
            {"host": host, "secretValue": secret_value, "headerName": header_name},
        )

    def list_vault_secrets(self) -> Dict[str, Any]:
        return self._request_json("GET", "/v1/vault/secrets")

    # --- Execution, Forking, Fleet Queue, & PR Publishing ---

    def run(
        self,
        task: str,
        mode: str = "aegis",
        enable_mcp: bool = True,
        enable_swarm: bool = True,
        require_final_approval: bool = False,
        repo_path: Optional[str] = None,
    ) -> Dict[str, Any]:
        payload: Dict[str, Any] = {
            "task": task,
            "mode": mode,
            "enableMcp": enable_mcp,
            "enableSwarm": enable_swarm,
            "requireFinalApproval": require_final_approval,
        }
        if repo_path:
            payload["repoPath"] = repo_path
        return self._request_json("POST", "/v1/runs", payload)

    def enqueue_job(
        self,
        task: str,
        priority: str = "normal",
        repo_path: Optional[str] = None,
    ) -> Dict[str, Any]:
        payload: Dict[str, Any] = {"task": task, "priority": priority}
        if repo_path:
            payload["repoPath"] = repo_path
        return self._request_json("POST", "/v1/jobs", payload)

    def get_job(self, job_id: str) -> Dict[str, Any]:
        return self._request_json("GET", f"/v1/jobs/{urllib.parse.quote(job_id, safe='')}")

    def wait_for_job(self, job_id: str, timeout_sec: float = 45.0, poll_sec: float = 0.35) -> Dict[str, Any]:
        deadline = time.time() + timeout_sec
        while time.time() < deadline:
            try:
                job = self.get_job(job_id)["job"]
                if job.get("status") in ("completed", "failed", "cancelled"):
                    return job
            except urllib.error.URLError:
                pass
            time.sleep(poll_sec)
        raise TimeoutError(f"Timed out waiting for fleet job {job_id}")

    def publish_job_pr(
        self,
        job_id: str,
        repository: str = "acme/billing-service",
        dry_run: bool = True,
    ) -> Dict[str, Any]:
        return self._request_json(
            "POST",
            f"/v1/jobs/{urllib.parse.quote(job_id, safe='')}/publish-pr",
            {"repository": repository, "dryRun": dry_run},
        )

    def fork(self, run_id: str, commit_hash: str) -> Dict[str, Any]:
        return self._request_json(
            "POST",
            f"/v1/runs/{urllib.parse.quote(run_id, safe='')}/fork",
            {"commitHash": commit_hash},
        )

    def set_kill_switch(self, active: bool, reason: str = "Python SDK halt") -> Dict[str, Any]:
        return self._request_json("POST", "/v1/fleet/kill-switch", {"active": active, "reason": reason})

    # --- Security, Red-Team, Attestation, Scanner, & Observability ---

    def run_redteam(self) -> Dict[str, Any]:
        return self._request_json("POST", "/v1/redteam")

    def test_custom_attack(self, attack_type: str, payload: str) -> Dict[str, Any]:
        return self._request_json(
            "POST",
            "/v1/sandbox/attack-test",
            {"attackType": attack_type, "payload": payload},
        )

    def scan_repo(self, repo_path: str = "sample-repo") -> Dict[str, Any]:
        return self._request_json("POST", "/v1/repos/scan", {"repoPath": repo_path})

    def get_attestation(self, run_id: str) -> Dict[str, Any]:
        return self._request_json("GET", f"/v1/runs/{urllib.parse.quote(run_id, safe='')}/attestation")

    def verify_attestation(self, bundle: Dict[str, Any]) -> Dict[str, Any]:
        return self._request_json("POST", "/v1/attestations/verify", bundle)

    def fault_localize(self, repo_path: str = "sample-repo", task_hint: str = "") -> Dict[str, Any]:
        return self._request_json("POST", "/v1/analysis/fault-localize", {"repoPath": repo_path, "taskHint": task_hint})

    def run_mutation_test(self, repo_path: str = "sample-repo", max_mutants: int = 8) -> Dict[str, Any]:
        return self._request_json("POST", "/v1/verification/mutation-test", {"repoPath": repo_path, "maxMutants": max_mutants})

    def get_merkle_proof(self, run_id: str, index: int = 0) -> Dict[str, Any]:
        return self._request_json("GET", f"/v1/runs/{urllib.parse.quote(run_id, safe='')}/merkle-proof?index={index}")

    def verify_merkle_proof(self, proof: Dict[str, Any]) -> Dict[str, Any]:
        return self._request_json("POST", "/v1/merkle/verify", proof)

    def get_causal_dag(self, run_id: str) -> Dict[str, Any]:
        return self._request_json("GET", f"/v1/runs/{urllib.parse.quote(run_id, safe='')}/causal-dag")

    def get_optimizer_stats(self) -> Dict[str, Any]:
        return self._request_json("GET", "/v1/optimizer/stats")

    def get_billing_usage(self) -> Dict[str, Any]:
        return self._request_json("GET", "/v1/billing/usage")

    def get_prometheus_metrics(self) -> str:
        return self._request_raw("GET", "/metrics")

    def export_compliance_report(self, run_id: str) -> str:
        return self._request_raw(
            "GET",
            f"/v1/runs/{urllib.parse.quote(run_id, safe='')}/compliance-report",
        )

    def send_github_webhook(
        self,
        payload: Dict[str, Any],
        event_type: str = "issues",
        secret: Optional[str] = None,
    ) -> Dict[str, Any]:
        raw = json.dumps(payload)
        extra = {"x-github-event": event_type}
        if secret:
            sig = hmac.new(secret.encode("utf-8"), raw.encode("utf-8"), hashlib.sha256).hexdigest()
            extra["x-hub-signature-256"] = f"sha256={sig}"
        req = urllib.request.Request(
            f"{self.base_url}/v1/webhooks/github",
            data=raw.encode("utf-8"),
            headers=self._headers(extra),
            method="POST",
        )
        with urllib.request.urlopen(req, timeout=self.timeout_sec) as resp:
            return json.loads(resp.read().decode("utf-8"))
