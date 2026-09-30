"""
VERIFIER (phase 2b, V-2) -- runs Skattestyrelsen's validation script v1.0.9 as a WHOLE PIPELINE
(`XMLValidator.run_analysis`, the same call its interactive `main.py` loop makes) over a SAF-T XML
file whose cash transactions carry SIGNATURES OUR SYSTEM PRODUCED.

Not intended to merge -- lives on a verify/ branch only.

The XML is the authority's own sample export (tools/authority/saf-t-sample-export.zip), with its
cashtransaction elements replaced by ours: nr, transID, transType, amounts, amntTp, empID,
transDate, transTime, signature and certificateData taken from our journal, in chain order, one
<cashregister> per register. companyIdent is set to the tenant's CVR. Nothing in the authority's
code is modified; the zip is extracted to a temp dir and `config.ini` is pre-written (language=en)
so its import-time language prompt does not fire.

v1.0.9's `validate_signature.py` seeds prev_signature="0", SKIPS the first transaction of each
register, and from the second on verifies each signature over a message built with the PREVIOUS
ELEMENT'S signature text -- i.e. it walks our chain, in document order, with its own code.

Protocol: JSON job on stdin -> JSON report on stdout. Exit 0 when a report was produced.
"""
from __future__ import annotations

import copy
import json
import os
import pathlib
import sys
import tempfile
import zipfile

NS = "urn:StandardAuditFile-Taxation-CashRegister:DK"
Q = "{%s}" % NS


def _extract(zip_path: pathlib.Path, into: pathlib.Path) -> pathlib.Path:
    with zipfile.ZipFile(zip_path) as archive:
        archive.extractall(into)
    for candidate in sorted(into.rglob("main.py")):
        return candidate.parent
    raise FileNotFoundError(f"no main.py inside {zip_path}")


def _set(el, tag, value):
    child = el.find(Q + tag)
    if child is None:
        raise KeyError(f"<{tag}> missing in template cashtransaction")
    child.text = value


def build_xml(repo_root: pathlib.Path, job: dict, out_dir: pathlib.Path) -> pathlib.Path:
    from lxml import etree

    with zipfile.ZipFile(repo_root / "tools" / "authority" / "saf-t-sample-export.zip") as z:
        name = [n for n in z.namelist() if n.endswith(".xml")][0]
        raw = z.read(name)
    tree = etree.fromstring(raw)
    for el in tree.iter(Q + "companyIdent"):
        el.text = job["companyIdent"]
    registers = tree.findall(".//" + Q + "cashregister")
    template_reg = registers[0]
    for extra in registers[1:]:
        extra.getparent().remove(extra)
    template_tx = template_reg.find(Q + "cashtransaction")
    parent = template_reg.getparent()
    anchor_index = parent.index(template_reg)
    parent.remove(template_reg)

    for i, (register_id, links) in enumerate(job["registers"].items()):
        reg = copy.deepcopy(template_reg)
        reg.find(Q + "registerID").text = register_id
        for old in reg.findall(Q + "cashtransaction"):
            reg.remove(old)
        for link in links:
            tx = copy.deepcopy(template_tx)
            for tag in ("nr", "transID", "transType", "transAmntIn", "transAmntEx", "amntTp",
                        "empID", "transDate", "transTime", "signature", "certificateData"):
                _set(tx, tag, link[tag])
            reg.append(tx)
        parent.insert(anchor_index + i, reg)

    # The naming validator reads the file name; keep the authority's pattern with our CVR.
    path = out_dir / f"SAF-T Cash Register_{job['companyIdent']}_20260601120000_1_1.xml"
    path.write_bytes(etree.tostring(tree, xml_declaration=True, encoding="UTF-8"))
    return path


def main() -> int:
    job = json.load(sys.stdin)
    real_stdout = sys.stdout
    sys.stdout = sys.stderr  # anything the authority print()s must not corrupt our JSON
    repo_root = pathlib.Path(job["repoRoot"])
    report: dict = {}
    home = os.getcwd()
    with tempfile.TemporaryDirectory(prefix="v109-pipeline-", ignore_cleanup_errors=True) as ws:
        work = pathlib.Path(ws)
        root = _extract(repo_root / "tools" / "authority" / "ufst-xml-validation-v109.zip", work / "v109")
        (root / "config.ini").write_text("[Settings]\nlanguage = en\n", encoding="utf-8")
        # SAF-T.xsd imports the xmldsig schema from http://www.w3.org/TR/xmldsig-core/... . The zip
        # ships that very file in templates/; an XML catalog maps the URL to it so the run is offline
        # and does not depend on w3.org answering a CI runner. The authority's files are untouched.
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
        xml_path = build_xml(repo_root, job, work)
        import lxml.etree as _le

        report["lxml"] = f"{_le.LXML_VERSION} libxml2 {_le.LIBXML_VERSION}"
        report["xmlBytes"] = xml_path.stat().st_size
        report["registers"] = {k: len(v) for k, v in job["registers"].items()}
        os.chdir(root)
        sys.path.insert(0, str(root))
        from main import XMLValidator  # type: ignore  # the authority's own class, unmodified

        validator = XMLValidator()
        validations = validator.run_analysis(
            xml_file_path=str(xml_path), delete_xml_file=False, write_report=False, run_value_test=True
        ) or []
        report["signatureCheckName"] = validator.check.signature_check
        report["statusError"] = str(validator.status.error)
        report["signature_error_flag"] = validator.signature_error
        report["validations"] = [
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
    json.dump(report, real_stdout)
    return 0


if __name__ == "__main__":
    try:
        sys.exit(main())
    except Exception as error:  # noqa: BLE001
        import traceback

        json.dump({"harnessError": f"{type(error).__name__}: {error}", "tb": traceback.format_exc()}, sys.__stdout__)
        sys.exit(2)
