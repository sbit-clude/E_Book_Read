"""Creates small test books (html / md / epub / docx) with images for smoke tests."""

import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "_testdata" / "books"
IMAGE = ROOT / "assets" / "branding" / "ebookread.png"


def write_html_and_md():
    OUT.mkdir(parents=True, exist_ok=True)
    (OUT / "picture.png").write_bytes(IMAGE.read_bytes())
    (OUT / "sample.html").write_text(
        """<!doctype html><html><head><title>t</title></head><body>
<h1>第一章 图片测试</h1>
<p>这是第一段正文。</p>
<p><img src="picture.png" alt="book"></p>
<h2>1.1 小节标题</h2>
<p>图片之后的一段。</p>
</body></html>""",
        encoding="utf-8",
    )
    (OUT / "sample.md").write_text(
        """# 第一章 图片测试

这是第一段正文。

![book](picture.png)

## 1.1 小节标题

图片之后的一段。
""",
        encoding="utf-8",
    )


def write_epub():
    OUT.mkdir(parents=True, exist_ok=True)
    path = OUT / "sample.epub"
    container = """<?xml version="1.0"?>
<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">
  <rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles>
</container>"""
    opf = """<?xml version="1.0" encoding="utf-8"?>
<package xmlns="http://www.idpf.org/2007/opf" unique-identifier="id" version="3.0">
  <metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="id">test</dc:identifier><dc:title>Test</dc:title><dc:language>zh</dc:language></metadata>
  <manifest>
    <item id="c1" href="chapter1.xhtml" media-type="application/xhtml+xml"/>
    <item id="img1" href="images/pic.png" media-type="image/png"/>
  </manifest>
  <spine><itemref idref="c1"/></spine>
</package>"""
    chapter = """<?xml version="1.0" encoding="utf-8"?>
<html xmlns="http://www.w3.org/1999/xhtml"><head><title>c1</title></head><body>
<h1>第一章 EPUB标题</h1>
<p>EPUB 第一段。</p>
<p><img src="images/pic.png" alt="pic"/></p>
<h2>1.1 EPUB 小节</h2>
<p>EPUB 图片后的段落。</p>
</body></html>"""
    with zipfile.ZipFile(path, "w", zipfile.ZIP_DEFLATED) as z:
        z.writestr("mimetype", "application/epub+zip", compress_type=zipfile.ZIP_STORED)
        z.writestr("META-INF/container.xml", container)
        z.writestr("OEBPS/content.opf", opf)
        z.writestr("OEBPS/chapter1.xhtml", chapter)
        z.write(IMAGE, "OEBPS/images/pic.png")
    print("wrote", path)


def write_docx():
    try:
        from docx import Document
        from docx.shared import Inches
    except Exception:
        write_minimal_docx()
        return
    OUT.mkdir(parents=True, exist_ok=True)
    path = OUT / "sample.docx"
    document = Document()
    document.add_heading("第一章 DOCX标题", level=1)
    document.add_paragraph("DOCX 第一段正文。")
    document.add_picture(str(IMAGE), width=Inches(2))
    document.add_heading("1.1 DOCX 小节", level=2)
    document.add_paragraph("DOCX 图片后的段落。")
    document.save(str(path))
    print("wrote", path)


def write_minimal_docx():
    OUT.mkdir(parents=True, exist_ok=True)
    path = OUT / "sample.docx"
    content_types = """<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
 <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
 <Default Extension="xml" ContentType="application/xml"/>
 <Default Extension="png" ContentType="image/png"/>
 <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
</Types>"""
    rels = """<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
 <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
</Relationships>"""
    doc_rels = """<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
 <Relationship Id="rId5" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/pic.png"/>
</Relationships>"""
    document = """<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"
 xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"
 xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"
 xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing"
 xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture">
  <w:body>
    <w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:r><w:t>第一章 DOCX标题</w:t></w:r></w:p>
    <w:p><w:r><w:t>DOCX 第一段正文。</w:t></w:r></w:p>
    <w:p><w:r><w:drawing><wp:inline><wp:docPr id="1" name="pic"/><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic><pic:nvPicPr><pic:cNvPr id="1" name="pic.png"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="rId5"/></pic:blipFill><pic:spPr/></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p>
    <w:p><w:pPr><w:pStyle w:val="Heading2"/></w:pPr><w:r><w:t>1.1 DOCX 小节</w:t></w:r></w:p>
    <w:p><w:r><w:t>DOCX 图片后的段落。</w:t></w:r></w:p>
  </w:body>
</w:document>"""
    with zipfile.ZipFile(path, "w", zipfile.ZIP_DEFLATED) as z:
        z.writestr("[Content_Types].xml", content_types)
        z.writestr("_rels/.rels", rels)
        z.writestr("word/document.xml", document)
        z.writestr("word/_rels/document.xml.rels", doc_rels)
        z.write(IMAGE, "word/media/pic.png")
    print("wrote", path)


if __name__ == "__main__":
    write_html_and_md()
    write_epub()
    write_docx()
