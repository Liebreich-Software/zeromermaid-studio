#!/usr/bin/env python3
"""Zero-dependency reproducible .vsix packager for ZeroMermaid Studio."""
import hashlib
import json
import pathlib
import re
import xml.etree.ElementTree as ET
from xml.sax.saxutils import escape as xml_escape, quoteattr
import zipfile

ROOT = pathlib.Path(__file__).resolve().parent.parent
VS = ROOT / "vscode"
PKG = json.loads((VS / "package.json").read_text(encoding="utf-8"))
OUT_VSIX = VS / f"{PKG['name']}-{PKG['version']}.vsix"

CONTENT_TYPES = """<?xml version="1.0" encoding="utf-8"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension=".json" ContentType="application/json"/>
  <Default Extension=".js" ContentType="application/javascript"/>
  <Default Extension=".md" ContentType="text/markdown"/>
  <Default Extension=".txt" ContentType="text/plain"/>
  <Default Extension=".png" ContentType="image/png"/>
  <Default Extension=".svg" ContentType="image/svg+xml"/>
  <Default Extension=".vsixmanifest" ContentType="text/xml"/>
</Types>
"""

MANIFEST = f"""<?xml version="1.0" encoding="utf-8"?>
<PackageManifest Version="2.0.0" xmlns="http://schemas.microsoft.com/developer/vsx-schema/2011">
  <Metadata>
    <Identity Language="en-US" Id={quoteattr(PKG['name'])} Version={quoteattr(PKG['version'])} Publisher={quoteattr(PKG['publisher'])}/>
    <DisplayName>{xml_escape(PKG['displayName'])}</DisplayName>
    <Description xml:space="preserve">{xml_escape(PKG['description'])}</Description>
    <Tags>{xml_escape(",".join(PKG['keywords']))}</Tags>
    <Categories>{xml_escape(",".join(PKG['categories']))}</Categories>
    <GalleryFlags>Public</GalleryFlags>
    <Properties>
      <Property Id="Microsoft.VisualStudio.Code.Engine" Value={quoteattr(PKG['engines']['vscode'])}/>
      <Property Id="Microsoft.VisualStudio.Services.Links.Learn" Value={quoteattr(PKG['homepage'])}/>
      <Property Id="Microsoft.VisualStudio.Services.Links.Support" Value={quoteattr(PKG['bugs']['url'])}/>
      <Property Id="Microsoft.VisualStudio.Services.Links.Source" Value={quoteattr(PKG['repository']['url'])}/>
      <Property Id="Microsoft.VisualStudio.Services.Content.Pricing" Value="Free"/>
    </Properties>
    <Icon>extension/marketplace/icon-256x256.png</Icon>
    <License>extension/LICENSE.txt</License>
  </Metadata>
  <Installation>
    <InstallationTarget Id="Microsoft.VisualStudio.Code"/>
  </Installation>
  <Dependencies/>
  <Assets>
    <Asset Type="Microsoft.VisualStudio.Code.Manifest" Path="extension/package.json" Addressable="true"/>
    <Asset Type="Microsoft.VisualStudio.Services.Content.Details" Path="extension/README.md" Addressable="true"/>
    <Asset Type="Microsoft.VisualStudio.Services.Content.License" Path="extension/LICENSE.txt" Addressable="true"/>
    <Asset Type="Microsoft.VisualStudio.Services.Icons.Default" Path="extension/marketplace/icon-256x256.png" Addressable="true"/>
  </Assets>
</PackageManifest>
"""

ET.fromstring(CONTENT_TYPES)
ET.fromstring(MANIFEST)

INCLUDE = ["package.json", "README.md", "LICENSE.txt", "PRIVACY_AND_SECURITY.md", "marketplace/icon-256x256.png", "media/zeromermaid-icon.svg"]
for f in sorted((VS / "src").rglob("*.js")):
    INCLUDE.append(str(f.relative_to(VS)))

DT = (2026, 12, 31, 0, 0, 0)
with zipfile.ZipFile(OUT_VSIX, "w", compression=zipfile.ZIP_DEFLATED, compresslevel=9) as zf:
    for name, data in [("[Content_Types].xml", CONTENT_TYPES.encode("utf-8")), ("extension.vsixmanifest", MANIFEST.encode("utf-8"))]:
        zi = zipfile.ZipInfo(name, date_time=DT)
        zi.compress_type = zipfile.ZIP_DEFLATED
        zi.external_attr = 0o644 << 16
        zf.writestr(zi, data, compress_type=zipfile.ZIP_DEFLATED, compresslevel=9)
    for rel in INCLUDE:
        p = VS / rel
        assert p.is_file(), f"missing {p}"
        zi = zipfile.ZipInfo(f"extension/{rel}", date_time=DT)
        zi.compress_type = zipfile.ZIP_DEFLATED
        zi.external_attr = 0o644 << 16
        zf.writestr(zi, p.read_bytes(), compress_type=zipfile.ZIP_DEFLATED, compresslevel=9)

with zipfile.ZipFile(OUT_VSIX, "r") as zf:
    assert zf.testzip() is None
    for rel in INCLUDE:
        assert zf.read(f"extension/{rel}") == (VS / rel).read_bytes()
    names = zf.namelist()
    assert not any("tests/" in n or "preview-" in n or "node_modules" in n for n in names)
    for n in names:
        if n.endswith((".js", ".json", ".md", ".txt", ".xml")):
            txt = zf.read(n).decode("utf-8", errors="ignore")
            assert "BEGIN ED25519 PRIVATE KEY" not in txt
            assert "BEGIN PRIVATE KEY" not in txt
            assert not re.search(r"sk_live_[A-Za-z0-9]{12,}", txt)
            assert not re.search(r"whsec_[A-Za-z0-9]{12,}", txt)

sha = hashlib.sha256(OUT_VSIX.read_bytes()).hexdigest()
print(f"VSIX_OK: {OUT_VSIX.name} bytes={OUT_VSIX.stat().st_size} entries={len(names)} sha256={sha}")
sums = [f"{hashlib.sha256(f.read_bytes()).hexdigest()}  {f.relative_to(ROOT)}" for f in [OUT_VSIX, ROOT / "cli/zeromermaid-ci.js", VS / "marketplace/icon-256x256.png", VS / "marketplace/preview-dashboard-1280x720.png"]]
(ROOT / "SHA256SUMS.txt").write_text("\n".join(sums) + "\n", encoding="utf-8")
print("SHA256SUMS_OK")
