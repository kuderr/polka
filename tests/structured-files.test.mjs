import test from 'node:test'
import assert from 'node:assert/strict'
import { readTable } from '../src/structured/delimited.ts'
import { decodeText, maxText, structuredFormat } from '../src/structured/fileText.ts'
import { readJson } from '../src/structured/json.ts'

test('CSV preserves text, leading zeroes, quoted newlines, doubled quotes and blank fields', () => {
  const csv = '\uFEFFid;place;comment;iso\r\n0002;Туман;"лес;\r\n""река""";320\r\n0003;;;'
  assert.deepEqual(readTable(csv), [
    ['id', 'place', 'comment', 'iso'],
    ['0002', 'Туман', 'лес;\r\n"река"', '320'],
    ['0003', '', '', ''],
  ])
  assert.deepEqual(readTable('a,b\r\n1,"=SUM(C2,C3)"\n\n3,+4'), [
    ['a', 'b'],
    ['1', '=SUM(C2,C3)'],
    [''],
    ['3', '+4'],
  ])
  assert.deepEqual(readTable('sep=;\n1;2,1;3,4;5,2\n6;7;8;9'), [
    ['1', '2,1', '3,4', '5,2'],
    ['6', '7', '8', '9'],
  ])
  assert.deepEqual(readTable('1,5;12,42\n0,12;7,1'), [
    ['1,5', '12,42'],
    ['0,12', '7,1'],
  ])
  assert.deepEqual(readTable('a\tb\r1\t"a\tb"\r'), [
    ['a', 'b'],
    ['1', 'a\tb'],
  ])
  assert.deepEqual(readTable('a,b;c\t x \r\nc,d;e,f\t0', true), [
    ['a,b;c', ' x '],
    ['c,d;e,f', '0'],
  ])
})

test('quoted cells survive round trips with all supported separators', () => {
  const items = ['甲乙', '☀️', '0', '1,5', ' \t \t', 'a;b', '""', 'one\ntwo', '\r', 'a"b', '']
  for (const sep of [',', ';', '\t']) {
    const rows = items.map((item, i) => [item, ...items.slice(i)])
    const csv = rows.map((row) => row.map((s) => '"' + s.replaceAll('"', '""') + '"').join(sep)).join('\r\n')
    assert.deepEqual(readTable(csv), rows)
  }
})

test('malformed quoted fields and oversize tables fall back without partial results', () => {
  for (const text of ['', '"', 'a,b\n"unfinished', '"OK"tail', '"odd""', 'one,t"wo']) {
    assert.equal(readTable(text), 'invalid')
  }
  for (const text of [
    ','.repeat(256),
    '1\n'.repeat(50001),
    '1,'.repeat(65537),
    'a'.repeat(65537),
    '"'.repeat(131076),
    ('x,'.repeat(199) + 'x\n').repeat(1001),
  ]) {
    assert.equal(readTable(text), 'limit')
  }
})

test('JSON keeps duplicate properties, key order and exact numeric tokens', () => {
  const source =
    '{ "12": 9007199254740993, "4": 1.00e+333, "4": -0, "__proto__": null, "a\\u0020b": [true, false, "x\\ny"] }'
  assert.deepEqual(readJson(source), {
    root: {
      array: false,
      items: [
        { key: '12', value: '9007199254740993' },
        { key: '4', value: '1.00e+333' },
        { key: '4', value: '-0' },
        { key: '__proto__', value: 'null' },
        {
          key: 'a b',
          value: {
            array: true,
            items: [
              { key: '0', value: 'true' },
              { key: '1', value: 'false' },
              { key: '2', value: '"x\\ny"' },
            ],
          },
        },
      ],
    },
  })
  for (const scalar of ['null', 'true', '-1.0', '"word"', '"a\\\\\\"b"'])
    assert.deepEqual(readJson(scalar), { root: scalar })
  assert.deepEqual(readJson('{"":0,"\\n":1}'), {
    root: {
      array: false,
      items: [
        { key: '', value: '0' },
        { key: '\n', value: '1' },
      ],
    },
  })
  assert.deepEqual(readJson(' \t[ ]\n'), { root: { array: true, items: [] } })
  assert.deepEqual(readJson('\uFEFF{\n}'), { root: { array: false, items: [] } })
})

test('JSON Lines uses actual line numbers, skips blank lines and rejects the whole malformed stream', () => {
  const data = '\uFEFF7\r\n \t \n{"sample":true}\n'
  assert.equal(readJson(data), 'invalid')
  assert.deepEqual(readJson(data, true), {
    root: {
      array: true,
      items: [
        { key: '1', value: '7' },
        { key: '3', value: { array: false, items: [{ key: 'sample', value: 'true' }] } },
      ],
    },
  })
  assert.equal(readJson('1\ntrue\n{"x":\n null}', true), 'invalid')
  assert.equal(readJson(' \n\t \r', true), 'invalid')
})

test('invalid and deeply nested JSON never yields misleading partial trees', () => {
  for (const malformed of [
    '',
    '{',
    '[',
    '}',
    '[]\n{}',
    '{"x":2,}',
    '[1,]',
    '[,1]',
    '[1 2]',
    '00',
    '1.',
    '{"a" 0}',
    '{ 1: "hi"}',
    '"bad\\q"',
    'nullx',
    '"a\nb"',
    'undefined',
    '[1,\u00a02]',
    '1:2',
    'NaN',
  ]) {
    assert.equal(readJson(malformed), 'invalid', malformed)
  }
  for (const big of [
    '['.repeat(49) + '0' + ']'.repeat(49),
    '[' + '0,'.repeat(24999) + '0]',
    '"' + 'x'.repeat(65536) + '"',
  ]) {
    assert.equal(readJson(big), 'limit')
  }
  assert.equal(readJson('\n'.repeat(25001), true), 'limit')
})

test('only recognized text formats get a structured reader', () => {
  for (const [file, format] of [
    ['A.cSv', 'csv'],
    ['input.TSV', 'tsv'],
    ['nested.123.JSON', 'json'],
    ['one.jsonl', 'jsonl'],
    ['two.ndjson', 'jsonl'],
    ['a.MD', 'markdown'],
    ['b.markdown', 'markdown'],
  ])
    assert.equal(structuredFormat(file), format)
  for (const file of ['data.xls', 'data.csv.html', 'plain.txt', 'wrong.md.', 'camera.c'])
    assert.equal(structuredFormat(file), undefined)
})

test('the text reader decodes UTF-8 and BOM-marked UTF-16 and declines invalid, binary or oversized data', async () => {
  const text = 'номер,имя\n01,☆'
  const decode = (bytes) => decodeText(new Blob([bytes]))
  assert.equal(await decode(text), text)
  assert.equal(await decode('\ufeff' + text), text)
  const utf16 = Buffer.from('\ufeff' + text, 'utf16le')
  assert.equal(await decode(utf16), text)
  assert.equal(await decode(utf16.swap16()), text)
  for (const bytes of [
    Buffer.from([0xff, 0xff]),
    Buffer.from([0xff, 0xfe, 65]),
    'a\0b',
    Buffer.from([0xf0, 0x80, 0x80, 0x80]),
  ]) {
    assert.equal(await decode(bytes), undefined)
  }
  assert.equal(
    await decodeText({ size: maxText + 1, arrayBuffer: () => assert.fail('read oversized file') }),
    undefined
  )
  assert.equal((await decode('a'.repeat(maxText))).length, maxText)
})
