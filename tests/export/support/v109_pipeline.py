"""
U-1 · Gate B -- runs Skattestyrelsen's validation script v1.0.9 as a WHOLE PIPELINE
(`XMLValidator.run_analysis`, the same call its interactive `main.py` loop makes) over ONE SAF-T XML
FILE GIVEN BY PATH.

Lifted from `origin/verify/2b-phase-202609301200:tests/verify/v109_pipeline.py` (2b's V-2, proven in
CI run 36750485869). Changed per PLAN.md "U-1":
  * it takes a path to an XML file instead of building one from the authority's sample;
  * it is OFFLINE BY CHECK (D-202): before the authority's `main.py` is imported, it patches
    `urllib.request.urlopen`, `socket.socket.connect` / `connect_ex`, `socket.create_connection` and
    `socket.getaddrinfo` in-process. Every attempt is recorded in the report's `networkAttempts` and
    then refused (raises). The caller fails the gate on any attempt. (`getaddrinfo` is patched too so
    that a refused attempt does not even leak a DNS query; `connect` covers `requests`/`urllib3`,
    which v1.0.9's `session.get` uses for CA-issuer fetches.)
  * `main.unexpected_error` is wrapped so that a check that CRASHES at the top level is reported in
    `unexpectedErrors`. v1.0.9's `__run_function` (main.py:549-556) swallows the exception and
    `__check_if_no_errors` then records that check as OK -- such a crash would otherwise read as a pass.

KNOWN RESIDUALS -- what this harness does NOT catch (stated, not hidden):
  * Swallowed errors BELOW `__run_function` are invisible to it. Known instances:
    - `validate_value_test.py:34`: `filter_transactions_on_date` catches everything and returns
      `None`; the event-report totals are then silently skipped (:101, :127).
    - `variables_value_test.py:73`: a bare `except: pass` around the basic-description lookup.
  * The tripwire is Python-level only. libxml2's C-level I/O (the xmldsig `xsd:import` resolved when
    the XSD is parsed) bypasses it; that import stays offline ONLY because `XML_CATALOG_FILES` maps
    the w3.org URL to the zip's local copy. A broken catalog would not show up in `networkAttempts`.

Nothing in the authority's code is modified: the zip is extracted to a temp dir, `config.ini` is
pre-written (language=en) so its import-time prompt does not fire, and an XML catalog maps the
xmldsig URL to the zip's own `templates/` copy (XML_CATALOG_FILES), as on the verify branch.

Protocol: JSON job on stdin -> JSON report on stdout. Exit 0 when a report was produced.
  job    = {"repoRoot": str, "xmlPath": str, "selfTest"?: "tripwire"}
  report = {"lxml", "statusError", "findings": [{check,status,type,element,row}],
            "networkAttempts": [str], "unexpectedErrors": [str]}  |  {"harnessError", "tb", ...}
"""
from __future__ import annotations

import json
import os
import pathlib
import sys
import tempfile
import zipfile

# ---- D-202 network tripwire: installed before ANY third-party or authority import ----------------
import socket
import urllib.request

NETWORK_ATTEMPTS: list[str] = []
UNEXPECTED_ERRORS: list[str] = []


class NetworkRefused(OSError):
    """Raised for every network attempt. An OSError, so callers handle it as a failed connection."""


def _refuse(what: str) -> NetworkRefused:
    NETWORK_ATTEMPTS.append(what)
    return NetworkRefused(f"network refused by the U-1 harness (D-202): {what}")


def _urlopen(url, *args, **kwargs):  # noqa: ANN001
    raise _refuse(f"urlopen {getattr(url, 'full_url', url)}")


def _connect(self, address):  # noqa: ANN001
    raise _refuse(f"socket.connect {address!r}")


def _connect_ex(self, address):  # noqa: ANN001
    raise _refuse(f"socket.connect_ex {address!r}")


def _create_connection(address, *args, **kwargs):  # noqa: ANN001
    raise _refuse(f"socket.create_connection {address!r}")


def _getaddrinfo(host, port, *args, **kwargs):  # noqa: ANN001
    raise _refuse(f"socket.getaddrinfo {host!r}:{port!r}")


urllib.request.urlopen = _urlopen
socket.socket.connect = _connect
socket.socket.connect_ex = _connect_ex
socket.create_connection = _create_connection
socket.getaddrinfo = _getaddrinfo
# --------------------------------------------------------------------------------------------------


def _extract(zip_path: pathlib.Path, into: pathlib.Path) -> pathlib.Path:
    with zipfile.ZipFile(zip_path) as archive:
        archive.extractall(into)
    for candidate in sorted(into.rglob("main.py")):
        return candidate.parent
    raise FileNotFoundError(f"no main.py inside {zip_path}")


def _self_test_tripwire() -> None:
    """Acceptance (6): call the network the way v1.0.9 would, through the names v1.0.9 uses."""
    from modules import validate_certificate  # type: ignore  # the authority's module, unmodified

    import requests  # v1.0.9's own dependency; main.py builds its session the same way

    session = requests.Session()
    probes = (
        # validate_certificate.py:62 -- `request.urlopen(ocsp_request, timeout=3)`
        lambda: validate_certificate.request.urlopen("http://tripwire.invalid/ocsp", timeout=3),
        # validate_certificate.py:120 -- `self.validator.session.get(ca_issuer)` (requests/urllib3)
        lambda: session.get("http://tripwire-requests.invalid/cacert.cer", timeout=3),
        lambda: socket.socket(socket.AF_INET, socket.SOCK_STREAM).connect(("192.0.2.1", 80)),
        lambda: socket.create_connection(("tripwire.invalid", 80), timeout=3),
        lambda: socket.getaddrinfo("tripwire.invalid", 80),
    )
    for probe in probes:
        try:
            probe()
        except (OSError, requests.exceptions.RequestException):
            pass  # refused, as required; the attempt is in NETWORK_ATTEMPTS


def main() -> int:
    job = json.load(sys.stdin)
    real_stdout = sys.stdout
    sys.stdout = sys.stderr  # anything the authority print()s must not corrupt our JSON
    repo_root = pathlib.Path(job["repoRoot"])
    xml_path = pathlib.Path(job["xmlPath"]).resolve()
    if not xml_path.is_file():
        raise FileNotFoundError(f"xmlPath is not a file: {xml_path}")
    report: dict = {}
    home = os.getcwd()
    with tempfile.TemporaryDirectory(prefix="v109-gate-", ignore_cleanup_errors=True) as ws:
        work = pathlib.Path(ws)
        root = _extract(repo_root / "tools" / "authority" / "ufst-xml-validation-v109.zip", work / "v109")
        (root / "config.ini").write_text("[Settings]\nlanguage = en\n", encoding="utf-8")
        # SAF-T.xsd imports the xmldsig schema from http://www.w3.org/TR/xmldsig-core/... . The zip
        # ships that very file in templates/; an XML catalog maps the URL to it so the run is offline.
        # Set BEFORE lxml is first imported (libxml2 reads it when catalogs initialise).
        catalog = work / "catalog.xml"
        local_dsig = (root / "templates" / "xmldsig-core-schema.xsd").resolve().as_uri()
        remote = "http://www.w3.org/TR/xmldsig-core/xmldsig-core-schema.xsd"
        catalog.write_text(
            '<?xml version="1.0"?>\n'
            '<catalog xmlns="urn:oasis:names:tc:entity:xmlns:xml:catalog">\n'
            f'  <uri name="{remote}" uri="{local_dsig}"/>\n'
            f'  <system systemId="{remote}" uri="{local_dsig}"/>\n'
            '</catalog>\n',
            encoding="utf-8",
        )
        os.environ["XML_CATALOG_FILES"] = catalog.resolve().as_uri()
        import lxml.etree as _le

        report["lxml"] = f"{_le.LXML_VERSION} libxml2 {_le.LIBXML_VERSION}"
        report["xmlPath"] = str(xml_path)
        report["xmlBytes"] = xml_path.stat().st_size
        os.chdir(root)
        sys.path.insert(0, str(root))
        import main as v109_main  # type: ignore  # the authority's own module, unmodified

        original_unexpected = v109_main.unexpected_error

        def _record_unexpected(error, *args, **kwargs):  # noqa: ANN001
            UNEXPECTED_ERRORS.append(f"{type(error).__name__}: {error}")
            return original_unexpected(error, *args, **kwargs)

        v109_main.unexpected_error = _record_unexpected

        if job.get("selfTest") == "tripwire":
            _self_test_tripwire()

        validator = v109_main.XMLValidator()
        validations = validator.run_analysis(
            xml_file_path=str(xml_path), delete_xml_file=False, write_report=False, run_value_test=True
        )
        if validations is None:
            raise RuntimeError("run_analysis returned None: v1.0.9 could not read the XML file")
        report["statusError"] = str(validator.status.error)
        report["findings"] = [
            {
                "check": str(getattr(v, "check", "")),
                "status": str(getattr(v, "status", "")),
                "type": str(getattr(v, "technical_error_type", "")),
                "element": str(getattr(v, "error_xml_element", "")),
                "row": str(getattr(v, "error_row", "")),
            }
            for v in validations
        ]
        os.chdir(home)
        try:
            from loguru import logger  # release any file sinks the authority opened in the temp dir

            logger.remove()
        except Exception:  # noqa: BLE001
            pass
    report["networkAttempts"] = list(NETWORK_ATTEMPTS)
    report["unexpectedErrors"] = list(UNEXPECTED_ERRORS)
    json.dump(report, real_stdout)
    return 0


if __name__ == "__main__":
    try:
        sys.exit(main())
    except Exception as error:  # noqa: BLE001
        import traceback

        json.dump(
            {
                "harnessError": f"{type(error).__name__}: {error}",
                "tb": traceback.format_exc(),
                "networkAttempts": list(NETWORK_ATTEMPTS),
                "unexpectedErrors": list(UNEXPECTED_ERRORS),
            },
            sys.__stdout__,
        )
        sys.exit(2)
