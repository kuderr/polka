import assert from 'node:assert/strict'

// Use the same small, synthetic library for joint UI tests and manual review.
// All five images come from the server's bundled examples.
export async function workingSet(db) {
  await db.rpc('previews', { done: false })
  const { generation, identity } = await db.rpc('state')
  const key = generation ?? identity
  const folder = async (name, folder = 0) => (await db.rpc('folder', { name, folder, generation: key })).id
  const project = await folder('Этюд о лесе')
  const nested = await folder('Раскадровка', project)
  const other = await folder('Архитектура')
  const { id: tag } = await db.rpc('createTag', { name: 'Свет', color: '#087e59', generation: key })
  const add = async (folder, title, body, image) => {
    const {
      ids: [id],
    } = await db.rpc('add', { generation: key, folder, items: [{ title, body, tag_ids: [tag] }] })
    if (image) {
      const cover = await fetch(db.base + '/examples/' + image + '.jpg')
      const result = await fetch(
        db.base + '/api/file?name=' + image + '.jpg&folder=' + folder + '&plan=0&cover=' + id,
        {
          method: 'POST',
          headers: { Authorization: 'Bearer ' + db.key, 'Content-Type': 'application/octet-stream' },
          body: await cover.arrayBuffer(),
        }
      )
      assert.ok(cover.ok && result.ok)
    }
    return id
  }
  const building = await add(
    other,
    'Свет в аркаде',
    'Блики на камне. Сравнить с ближним планом в лесу.',
    'hall'
  )
  const child = await add(
    nested,
    'Рассеянный свет',
    'Убрать блики на переднем плане, чтобы направить взгляд в глубину.',
    'spheres'
  )
  const first = await add(project, 'Туман и глубина', 'Блики в дымке холоднее, чем на опушке.', 'morning')
  const note = await add(
    project,
    'Дневник наблюдений',
    Array.from(
      { length: 24 },
      (_, i) =>
        '## Этюд ' +
        (i + 1) +
        '\n\n' +
        [
          'Край ближней ели темнее остальных. Дальние деревья постепенно растворяются в воздухе.',
          'Сгустить туман у самой земли. На верхушках елей оставить холодное небо.',
          'Тонкий ствол перекрывает широкую ветвь. Оставить просвет над их пересечением.',
          'За тёмным пятном переднего плана видна светлая полоса воды. Сохранить тонкий край.',
        ][i % 4]
    ).join('\n\n') +
      '\n\n## Место для солнца\n\nСравнить **блики** в тумане и у ближней ели.\n\n- [ ] Снять блики после дождя.'
  )
  const last = await add(
    project,
    'Солнце сквозь хвойный лес',
    'Тёплые блики на верхушках. Передний план оставить в тени.',
    'forest'
  )
  await add(0, 'Схема связей', 'Собрать кадры в порядке съёмки.', 'nodes')
  const { id: board } = await db.rpc('saveBoard', {
    generation: key,
    board_format: 4,
    scope: project,
    name: 'Схема света',
    scene: {
      nodes: [
        { kind: 'card', id: 'existing', item: first, x: 0, y: 0, w: 240, h: 190 },
        {
          kind: 'note',
          id: 'idea',
          x: 0,
          y: 275,
          w: 240,
          h: 115,
          tone: 'mint',
          text: 'Оставить просвет между деревьями.',
        },
      ],
      edges: [{ id: 'connection', from: 'existing', to: 'idea', start: 'b', end: 't', text: 'Глубина' }],
    },
  })
  return { generation: key, project, nested, other, first, note, last, child, building, board, tag }
}
