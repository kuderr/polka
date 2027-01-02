import { readFile } from 'node:fs/promises'
import { crc32, deflateRawSync } from 'node:zlib'

// Generate deterministic multipart attachments without shipping documents,
// invoking Office or relying on a host ZIP executable.
function zip(files) {
  const local = []
  const directory = []
  let offset = 0
  for (const [path, content] of Object.entries(files)) {
    const name = Buffer.from(path)
    const raw = Buffer.from(content)
    const data = deflateRawSync(raw)
    const header = Buffer.alloc(30)
    header.writeUInt32LE(0x04034b50)
    header.writeUInt16LE(20, 4)
    header.writeUInt16LE(8, 8)
    header.writeUInt32LE(crc32(raw), 14)
    header.writeUInt32LE(data.length, 18)
    header.writeUInt32LE(raw.length, 22)
    header.writeUInt16LE(name.length, 26)
    local.push(header, name, data)
    const entry = Buffer.alloc(46)
    entry.writeUInt32LE(0x02014b50)
    entry.writeUInt16LE(20, 4)
    header.copy(entry, 6, 4)
    entry.writeUInt32LE(offset, 42)
    directory.push(entry, name)
    offset += header.length + name.length + data.length
  }
  const end = Buffer.alloc(22)
  end.writeUInt32LE(0x06054b50)
  end.writeUInt16LE(directory.length / 2, 8)
  end.writeUInt16LE(directory.length / 2, 10)
  const central = Buffer.concat(directory)
  end.writeUInt32LE(central.length, 12)
  end.writeUInt32LE(offset, 16)
  return Buffer.concat([...local, central, end])
}
const ns = 'http://schemas.openxmlformats.org'
const rel = ns + '/officeDocument/2006/relationships'
const packageNs = ns + '/package/2006'
const ppt = ns + '/presentationml/2006/main'
const word = ns + '/wordprocessingml/2006/main'
const xls = ns + '/spreadsheetml/2006/main'
const drawing = ns + '/drawingml/2006/main'
function links(parts) {
  return (
    `<Relationships xmlns="${packageNs}/relationships">` +
    parts
      .map(
        ([id, type, target, external]) =>
          `<Relationship Id="${id}" Type="${rel}/${type}" Target="${target}"${external ? ' TargetMode="External"' : ''}/>`
      )
      .join('') +
    '</Relationships>'
  )
}

function book(path, kind, files) {
  const types = Object.keys(files)
    .filter((name) => name.endsWith('.xml'))
    .map((name) => {
      const type =
        name === path ? kind : name.startsWith('xl/') ? 'spreadsheetml.worksheet' : 'presentationml.slide'
      return `<Override PartName="/${name}" ContentType="application/vnd.openxmlformats-officedocument.${type}+xml"/>`
    })
  return zip({
    '[Content_Types].xml': `<Types xmlns="${packageNs}/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="png" ContentType="image/png"/>${types.join('')}</Types>`,
    '_rels/.rels': links([['r', 'officeDocument', path]]),
    ...files,
  })
}

export async function examples() {
  const image = await readFile(new URL('../src-tauri/icons/32x32.png', import.meta.url))
  const ids = Array.from({ length: 24 }, (_, i) => i + 1)
  const pictures = links([
    ['logo', 'image', '../media/logo.png'],
    ['remote', 'image', 'https://outside.invalid/image.png', true],
  ])
  const slides = {
    'ppt/presentation.xml': `<p:presentation xmlns:p="${ppt}" xmlns:r="${rel}"><p:sldIdLst>${ids.map((i) => `<p:sldId id="${255 + i}" r:id="r${i}"/>`).join('')}</p:sldIdLst><p:sldSz cx="12192000" cy="6858000"/></p:presentation>`,
    'ppt/_rels/presentation.xml.rels': links(ids.map((i) => ['r' + i, 'slide', 'slides/slide' + i + '.xml'])),
    'ppt/media/logo.png': image,
  }
  for (const i of ids) {
    slides['ppt/slides/slide' + i + '.xml'] = `<p:sld xmlns:p="${ppt}" xmlns:a="${drawing}" xmlns:r="${rel}">
      <p:cSld><p:spTree>
      <p:sp><p:spPr><a:xfrm><a:off x="600000" y="630000"/><a:ext cx="8000000" cy="1500000"/></a:xfrm></p:spPr>
      <p:txBody><a:p><a:r><a:rPr sz="3200" b="1"/><a:t>Глава ${i} &amp; тема</a:t></a:r></a:p></p:txBody></p:sp>
      <p:pic><p:blipFill><a:blip r:embed="logo"/></p:blipFill><p:spPr>
      <a:xfrm><a:off x="9300000" y="600000"/><a:ext cx="800000" cy="800000"/></a:xfrm></p:spPr></p:pic>
      <p:pic><p:blipFill><a:blip r:embed="remote"/></p:blipFill></p:pic>
      </p:spTree></p:cSld></p:sld>`
    slides['ppt/slides/_rels/slide' + i + '.xml.rels'] = pictures
  }
  const paper = {
    'word/document.xml': `<w:document xmlns:w="${word}" xmlns:r="${rel}" xmlns:a="${drawing}"><w:body>
    <w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:r><w:t>Лес &amp; свет</w:t></w:r></w:p>
    <w:p><w:r><w:drawing><a:blip r:embed="logo"/></w:drawing></w:r></w:p>
    <w:p><w:r><w:t>&lt;img src="https://outside.invalid"&gt;</w:t></w:r></w:p>
    </w:body></w:document>`,
    'word/_rels/document.xml.rels': links([['logo', 'image', 'media/logo.png']]),
    'word/media/logo.png': image,
  }
  const grid = {
    'xl/workbook.xml': `<workbook xmlns="${xls}" xmlns:r="${rel}"><sheets><sheet name="Данные" sheetId="1" r:id="r1"/><sheet name="Расчёт" sheetId="2" r:id="r2"/></sheets></workbook>`,
    'xl/_rels/workbook.xml.rels': links([
      ['r1', 'worksheet', 'worksheets/sheet1.xml'],
      ['r2', 'worksheet', 'worksheets/sheet2.xml'],
    ]),
    'xl/worksheets/sheet1.xml': `<worksheet xmlns="${xls}"><sheetData>
    <row r="1"><c r="A1" t="inlineStr"><is><t>Дуб</t></is></c><c r="C1"><v>7</v></c></row>
    <row r="2"><c r="A2" t="inlineStr"><is><t>Ель</t></is></c></row></sheetData></worksheet>`,
    'xl/worksheets/sheet2.xml': `<worksheet xmlns="${xls}"><sheetData><row r="1"><c r="A1"><f>40+2</f><v>42</v></c></row></sheetData></worksheet>`,
  }
  return {
    'Урок.PPTX': book('ppt/presentation.xml', 'presentationml.presentation.main', slides),
    'Задание.docx': book('word/document.xml', 'wordprocessingml.document.main', paper),
    'Замеры.xlsx': book('xl/workbook.xml', 'spreadsheetml.sheet.main', grid),
    'Ошибка.docx': Buffer.from('PK broken'),
  }
}
