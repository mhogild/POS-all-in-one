"""
AC-7 driver — runs Skattestyrelsen's OWN verification code against signatures we produced.

Build unit U-2. The decision this file implements, and what it deliberately does not cover, is
written down in `docs/AC-7-VERIFICATION.md`. Read that before changing anything here.

WHAT THIS IS
------------
Neither vendored authority script has a non-interactive entry point:

  * the krypterings-verifikationsscript's `main.py` is an unbounded `while True: input()` loop that
    NEVER EXITS and reports success only through loguru, to stderr;
  * validation script v1.0.9's `main.py` prompts for a language and a path, asks whether to delete
    its report, and emits an XLSX FILE RATHER THAN AN EXIT CODE. Its `modules/validate_certificate.py`
    also performs LIVE OCSP over the network on every run (`request.urlopen(..., timeout=3)`).

So this driver does not drive their `main.py` at all. It imports their VERIFICATION CORES —
unmodified, straight out of the vendored zips — and calls them directly:

  * krypterings : `conventions.verify_signature.verify_signature` over `conventions.variables.Signature`
  * v1.0.9      : `modules.conventions.verify_signature.SignatureVerificationStrategy`
                  over `modules.conventions.variables.Signature`

That is the authority's real acceptance logic, executing on our real signatures, with no network,
no spreadsheet and no interactive loop. `modules/validate_certificate.py` — the OCSP path — is
never imported.

THE VENDORED ZIPS ARE NEVER MODIFIED. They are extracted to a temporary directory per run.

A SECOND THING THIS DRIVER PROVES, WHICH IS EASY TO MISS
--------------------------------------------------------
Both scripts build the `;`-joined string THEMSELVES, from 11 separate field values, in their own
`Signature.full_message` property. This driver is therefore handed our ELEVEN FIELD VALUES and our
message separately, and checks that the authority's own join reproduces our formatter's output
byte for byte. That is an authority-sourced check of the canonical form (AC-8) — stronger than
comparing our formatter against a copy of the format string kept in our own fixture.

Protocol: a JSON job on stdin, a JSON report on stdout. Exit 0 when a report was produced (whatever
the verdicts), 2 when the harness itself could not run. Assertions belong to the caller.
"""

from __future__ import annotations

import base64
import json
import pathlib
import sys
import tempfile
import zipfile

# Field order is the contract (PLAN.md §4.4). Both authority `Signature` dataclasses take exactly
# these eleven, positionally, in this order — the two scripts spell the attribute names
# differently ("transID" vs "trans_id"), which is precisely why they are passed positionally.
FIELD_ORDER = [
    "previousSignature",
    "nr",
    "transId",
    "transType",
    "transDate",
    "transTime",
    "empId",
    "transAmntIn",
    "transAmntEx",
    "registerId",
    "companyIdent",
]


def _extract(zip_path: pathlib.Path, into: pathlib.Path) -> pathlib.Path:
    """Extracts a vendored zip and returns the directory that holds its `main.py`."""
    with zipfile.ZipFile(zip_path) as archive:
        archive.extractall(into)
    for candidate in sorted(into.rglob("main.py")):
        return candidate.parent
    raise FileNotFoundError(f"no main.py inside {zip_path}")


def _purge(prefixes: tuple[str, ...]) -> None:
    """Drops imported modules so the two scripts cannot see each other's packages."""
    for name in [m for m in list(sys.modules) if m.split(".")[0] in prefixes]:
        del sys.modules[name]


def _run_krypterings(root: pathlib.Path, job: dict) -> dict:
    sys.path.insert(0, str(root))
    try:
        from conventions.variables import Signature  # type: ignore
        from conventions.verify_signature import verify_signature  # type: ignore

        public_key = _public_key(job)
        results = []
        for case in job["cases"]:
            message = Signature(*[case["fields"][name] for name in FIELD_ORDER])
            results.append(
                {
                    "id": case["id"],
                    "message_matches_ours": message.full_message == case["message"],
                    "authority_message": message.full_message,
                    "accepted": bool(
                        verify_signature(
                            public_key=public_key,
                            message=message,
                            signature=base64.b64decode(case["signature"]),
                        )
                    ),
                }
            )
        return {"available": True, "results": results}
    finally:
        if str(root) in sys.path:
            sys.path.remove(str(root))
        _purge(("conventions",))


def _run_v109(root: pathlib.Path, job: dict) -> dict:
    sys.path.insert(0, str(root))
    try:
        # NOTE: `modules.conventions.variables` transitively imports pandas and lxml. That is why
        # the CI step installs them. `modules.validate_certificate` — the live-OCSP module — is
        # NOT imported here and never runs.
        from modules.conventions.variables import Signature  # type: ignore
        from modules.conventions.verify_signature import (  # type: ignore
            SignatureVerificationStrategy,
        )

        public_key = _public_key(job)
        results = []
        for case in job["cases"]:
            message = Signature(*[case["fields"][name] for name in FIELD_ORDER])
            strategy = SignatureVerificationStrategy(public_key)
            results.append(
                {
                    "id": case["id"],
                    "message_matches_ours": message.full_message == case["message"],
                    "authority_message": message.full_message,
                    "accepted": bool(
                        strategy.verify(
                            message=message,
                            signature=base64.b64decode(case["signature"]),
                        )
                    ),
                }
            )
        return {"available": True, "results": results}
    finally:
        if str(root) in sys.path:
            sys.path.remove(str(root))
        _purge(("modules",))


def _public_key(job: dict):
    """The public half, taken from the CERTIFICATE we would publish alongside the signature."""
    from cryptography import x509
    from cryptography.hazmat.backends import default_backend

    certificate = x509.load_pem_x509_certificate(
        job["certificatePem"].encode("utf-8"), default_backend()
    )
    return certificate.public_key()


def main() -> int:
    job = json.load(sys.stdin)
    repo_root = pathlib.Path(job["repoRoot"])
    report: dict = {"scripts": {}}

    with tempfile.TemporaryDirectory(prefix="ac7-authority-") as workspace:
        work = pathlib.Path(workspace)
        for name, archive, runner in (
            (
                "krypterings",
                "ufst-xml-encryptionvalidation-script.zip",
                _run_krypterings,
            ),
            ("v109", "ufst-xml-validation-v109.zip", _run_v109),
        ):
            zip_path = repo_root / "tools" / "authority" / archive
            try:
                root = _extract(zip_path, work / name)
                report["scripts"][name] = runner(root, job)
                report["scripts"][name]["archive"] = archive
            except Exception as error:  # noqa: BLE001 - reported, not swallowed
                report["scripts"][name] = {
                    "available": False,
                    "archive": archive,
                    "error": f"{type(error).__name__}: {error}",
                }

    json.dump(report, sys.stdout)
    return 0


if __name__ == "__main__":
    try:
        sys.exit(main())
    except Exception as error:  # noqa: BLE001
        json.dump({"harnessError": f"{type(error).__name__}: {error}"}, sys.stdout)
        sys.exit(2)
