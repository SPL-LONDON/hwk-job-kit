// Builds a simple, ATS-friendly Word CV in the browser from the tailored CV data. Nothing is uploaded.
(function () {
  "use strict";
  const x = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const run = (t, o = {}) => `<w:r><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:cs="Calibri"/>${o.b ? "<w:b/>" : ""}${o.color ? `<w:color w:val="${o.color}"/>` : ""}<w:sz w:val="${o.sz || 21}"/></w:rPr><w:t xml:space="preserve">${x(t)}</w:t></w:r>`;
  const para = (runs, o = {}) => `<w:p><w:pPr>${o.bullet ? '<w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr>' : ""}<w:spacing w:before="${o.before ?? 0}" w:after="${o.after ?? 60}"/>${o.center ? '<w:jc w:val="center"/>' : ""}${o.rule ? '<w:pBdr><w:bottom w:val="single" w:sz="6" w:space="2" w:color="3D6BFF"/></w:pBdr>' : ""}${o.tabRight ? '<w:tabs><w:tab w:val="right" w:pos="9638"/></w:tabs>' : ""}</w:pPr>${runs}</w:p>`;
  const head = (t) => para(run(t.toUpperCase(), { b: true, sz: 22, color: "1B2D42" }), { before: 200, after: 80, rule: true });

  function body(cv) {
    let o = "";
    o += para(run(cv.name || "Your Name", { b: true, sz: 36, color: "1B2D42" }), { center: true, after: 40 });
    if (cv.contact_line) o += para(run(cv.contact_line, { sz: 19, color: "444444" }), { center: true, after: 80 });
    if (cv.headline) o += para(run(cv.headline, { b: true, sz: 22, color: "3D6BFF" }), { center: true, after: 120 });
    if (cv.profile) { o += head("Profile"); o += para(run(cv.profile)); }
    if (cv.key_results?.length) { o += head("Key results"); for (const k of cv.key_results) o += para(run(k), { bullet: true, after: 30 }); }
    if (cv.experience?.length) {
      o += head("Experience");
      for (const e of cv.experience) {
        o += para(run(`${e.title}, ${e.employer}`, { b: true }) + `<w:r><w:tab/></w:r>` + run(e.dates || "", { color: "555555", sz: 19 }), { before: 100, after: 40, tabRight: true });
        for (const b of e.bullets || []) o += para(run(b), { bullet: true, after: 30 });
      }
    }
    if (cv.skills?.length) { o += head("Skills"); o += para(run(cv.skills.join(" · "))); }
    if (cv.education?.length) { o += head("Education"); for (const ed of cv.education) o += para(run(ed), { after: 40 }); }
    return o;
  }

  async function build(cv) {
    const zip = new window.JSZip();
    zip.file("[Content_Types].xml", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/numbering.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.numbering+xml"/></Types>`);
    zip.file("_rels/.rels", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>`);
    zip.file("word/_rels/document.xml.rels", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/numbering" Target="numbering.xml"/></Relationships>`);
    zip.file("word/numbering.xml", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:numbering xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:abstractNum w:abstractNumId="0"><w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="bullet"/><w:lvlText w:val="•"/><w:lvlJc w:val="left"/><w:pPr><w:ind w:left="360" w:hanging="260"/></w:pPr><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri"/></w:rPr></w:lvl></w:abstractNum><w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num></w:numbering>`);
    zip.file("word/document.xml", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${body(cv)}<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1000" w:right="1134" w:bottom="1000" w:left="1134" w:header="500" w:footer="500" w:gutter="0"/></w:sectPr></w:body></w:document>`);
    return zip.generateAsync({ type: "blob", mimeType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document" });
  }
  window.__hwkDocx = { build };
})();
