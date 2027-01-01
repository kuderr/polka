"""Collect notices from local, locked dependency trees with Python 3.11+."""
from __future__ import annotations

import json
import os
import re
import tomllib
from collections import defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
CARGO = Path(os.environ.get("CARGO_HOME", Path.home() / ".cargo"))
licenses = defaultdict(set)
packages = []
missing = []


def add(name: str, license_id: str, source: str, folder: Path) -> None:
    seq = []
    for path in sorted(folder.iterdir(), key=lambda p: p.name):
        if not re.match(r"(?i)^(copying|licen[cs]e|notice|copyright|ofl|unlicense)(?:[._-].*)?$",path.name):
            continue
        if not path.is_file() or path.suffix in (".png", ".js", ".css"):
            continue
        content = path.read_text("utf-8", errors="replace").strip()
        if content:
            licenses[content].add(name)
            seq.append(path.name)
    packages.append(f"{name} | {license_id} | {source}")


npm = json.loads((ROOT / "package-lock.json").read_text("utf-8"))
for sub, info in npm["packages"].items():
    if not sub:
        continue
    folder = ROOT / sub
    if not (folder / "package.json").is_file():
        continue
    package = json.loads((folder / "package.json").read_text("utf-8"))
    if package["version"] != info["version"]:
        raise ValueError(f"{sub} doesn't match package-lock.json")
    name = package["name"]
    add(f'{name} {info["version"]}',info.get("license","See package"),
        f'https://www.npmjs.com/package/{name}/v/{info["version"]}',folder)

crates = tomllib.loads((ROOT / "src-tauri" / "Cargo.lock").read_text("utf-8"))
registries = list((CARGO / "registry" / "src").glob("*"))
for package in crates["package"]:
    if "source" not in package:
        continue
    name = package["name"]
    version = package["version"]
    label = f"{name} {version}"
    url = f"https://crates.io/crates/{name}/{version}"
    path = next((base / f"{name}-{version}" for base in registries
                 if (base / f"{name}-{version}" / "Cargo.toml").is_file()),None)
    if path:
        info = tomllib.loads((path / "Cargo.toml").read_text("utf-8"))["package"]
        add(label,info.get("license",info.get("license-file","See package")),url,path)
    else:
        missing.append(label)
        packages.append(f"{label} | see package | {url}")

licenses[(ROOT / "shadcn.LICENSE").read_text("utf-8").strip()].add("shadcn/ui")
# Crate licenses describe the Rust bindings separately from their embedded font data.
# Keep those font notices in binary distributions as well as the source tree.
licenses[(ROOT / "src-tauri/src/agents/render/fonts.LICENSE").read_text("utf-8").strip()].add(
    "Polka offline board renderer: embedded fonts and drawing libraries")
packages.append("shadcn/ui | MIT | https://github.com/shadcn-ui/ui")
output = ROOT / "docs" / "THIRD_PARTY.txt"
output.parent.mkdir(exist_ok=True)
with output.open("w",encoding="utf-8",newline="\n") as file:
    file.write(f'Polka {npm["version"]} | Third-party software\n\n')
    file.write("Index of the Rust lockfile and installed npm dependencies, including build tools,\n")
    file.write("optional features and other targets. Source packages are available at the URLs below.\n")
    file.write("License and notice files from these packages follow, grouped by identical text.\n\n")
    file.write("\n".join(sorted(set(packages),key=str.casefold)))
    for content, authors in sorted(licenses.items(),key=lambda entry: sorted(entry[1])):
        file.write("\n\n" + "-" * 70 + "\n")
        file.write(", ".join(sorted(authors))+"\n\n"+content)
    file.write("\n\n" + "-" * 70 + "\n")
    file.write((ROOT / "agent-icons.LICENSE").read_text("utf-8").strip()+"\n")
print(len(packages), "packages,", len(licenses), "notices,",len(missing),"uncached crates,",output.stat().st_size,"bytes")
