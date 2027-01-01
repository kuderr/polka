import assert from 'node:assert/strict'
import { languages, chooseLanguage, tr } from '../src/i18n.ts'
import { launchBrowser } from './browser.mjs'
import { fresh, start } from './fixture.mjs'

const db = await start(await fresh())
let browser, page
const errors = []
const state = () => db.rpc('state')
const shot = async (name) => {
  if (process.env.POLKA_TAG_SHOTS)
    await page.screenshot({ path: process.env.POLKA_TAG_SHOTS + '/' + name + '.png' })
}
async function checkLocalizedLayouts() {
  const initial = await state()
  const generation = initial.generation ?? initial.identity
  const longName = 'Lighting2026'.repeat(8)
  await db.rpc('createTag', { generation, name: longName })
  const removed = await db.rpc('createTag', { generation, name: 'Deleted layout sample' })
  await db.rpc('deleteTag', { generation, id: removed.id, version: removed.version })
  const issues = []
  let cases = 0
  for (const lang of Object.keys(languages)) {
    await chooseLanguage(lang, false)
    for (const theme of ['light', 'dark']) {
      page = await browser.newPage({
        locale: lang,
        colorScheme: theme,
        reducedMotion: 'reduce',
        hasTouch: true,
        viewport: { width: 1280, height: 800 },
      })
      page.setDefaultTimeout(7500)
      page.on('pageerror', (error) => errors.push(error.message))
      await page.addInitScript((language) => {
        localStorage.setItem('polka.language', language)
        localStorage.setItem('polka.shortcuts', JSON.stringify({ tags: 'Shift+KeyY' }))
      }, lang)
      await page.goto(await db.link())
      await page.locator('html[lang="' + lang + '"]').waitFor()
      const button = (name, root = page) => root.getByRole('button', { name: tr(name), exact: true })
      async function fits(surface, selector) {
        for (const width of [1280, 1120, 768, 390, 360, 320]) {
          await page.setViewportSize({ width, height: 800 })
          await page.evaluate(() => document.fonts.ready)
          const invalid = await page.evaluate(async (selector) => {
            await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
            const root = document.querySelector(selector)
            const elements = [
              document.documentElement,
              root,
              ...root.querySelectorAll(
                '.tag-mode, .tag-mode button, .tag-dialog-actions, .tag-row, button, input, [role=option]'
              ),
            ]
            return elements.flatMap((el) => {
              const rect = el.getBoundingClientRect()
              if (!rect.width || !rect.height) return []
              const clipped =
                rect.left < -1 ||
                rect.right > innerWidth + 1 ||
                (!el.matches('input') && el.scrollWidth > el.clientWidth + 1)
              const touch =
                el.matches('button, input, [role=option]') && Math.min(rect.width, rect.height) < 43
              return clipped || touch
                ? [[el.className || el.tagName, rect.width, rect.height, el.scrollWidth - el.clientWidth]]
                : []
            })
          }, selector)
          if (invalid.length) issues.push({ lang, theme, width, surface, invalid })
          cases++
          if (process.env.POLKA_TAG_SHOTS && [320, 1280].includes(width) && ['ru', 'de'].includes(lang))
            await shot(['tags-layout', lang, theme, surface, width].join('-'))
        }
      }
      await button('Фильтр по тегам').click()
      await page.locator('.tag-popover [role=option]').first().waitFor()
      await fits('filter', '.tag-popover')
      await button('Готово', page.locator('.tag-popover')).click()
      await page.locator('.tag-popover').waitFor({ state: 'hidden' })
      await page
        .locator('.material-body')
        .first()
        .click({ modifiers: ['ControlOrMeta'] })
      await page.keyboard.press('Shift+y')
      await page.locator('.tag-dialog').waitFor()
      await fits('bulk', '.tag-dialog')
      await page.keyboard.press('Escape')
      await page.locator('.tag-dialog').waitFor({ state: 'hidden' })
      await page.keyboard.press('ControlOrMeta+,')
      const settings = page.locator('.preferences')
      await button('Библиотека', settings).click()
      await page.locator('.tag-settings').waitFor()
      await fits('settings', '.tag-settings')
      await button('Новый тег', settings).click()
      const editor = page.locator('.tag-dialog')
      await editor.getByLabel(tr('Название'), { exact: true }).fill(longName)
      await fits('editor', '.tag-dialog')
      await button('Отмена', editor).click()
      await editor.waitFor({ state: 'hidden' })
      await settings.locator('.tag-settings button:focus').waitFor()
      const actions = settings.getByRole('button', { name: tr('Действия ·') + ' ' + longName, exact: true })
      await actions.click()
      await page.getByRole('menuitem', { name: tr('Объединить теги'), exact: true }).click()
      await button('Выбрать тег', editor).click()
      await page.locator('.tag-popover').getByRole('option', { name: 'Мир', exact: true }).click()
      await editor.locator('.tag-impact').waitFor()
      await editor.locator('.tag-select:focus').waitFor()
      await fits('merge', '.tag-dialog')
      await button('Отмена', editor).click()
      await editor.waitFor({ state: 'hidden' })
      await actions.click()
      await page.getByRole('menuitem', { name: tr('Удалить тег'), exact: true }).click()
      await fits('delete', '.tag-dialog')
      await button('Отмена', editor).click()
      await editor.waitFor({ state: 'hidden' })
      await page.close()
    }
  }
  assert.deepEqual(issues, [], JSON.stringify(issues.slice(0, 8)))
  console.log('TAG LAYOUT PASS · ' + cases + ' views, 8 languages, two themes and touch targets')
}
try {
  await db.rpc('previews', { done: false })
  const initial = await state()
  const generation = initial.generation ?? initial.identity
  const create = async (name, color) => (await db.rpc('createTag', { generation, name, color })).id
  const world = await create('Мир', '#d48b28')
  const art = await create('3D графика', '#218579')
  const other = await create('Другая тема', '#8899aa')
  const { id: folder } = await db.rpc('folder', { name: 'Практика освещения' })
  const { id: plan } = await db.rpc('plan', { name: 'Вечерняя практика' })
  const body = 'Проверь **рассеяние** света в сцене.\n\n- [ ] Сравни два ракурса.'
  const { ids } = await db.rpc('add', {
    generation,
    folder,
    items: [
      { title: 'Свет и туман', body, tag_ids: [world, art] },
      {
        title: 'Рельеф и атмосфера',
        body: 'Добавь туман над водой. Сверь цвет неба с отражением.',
        tag_ids: [world],
      },
      { title: 'Материалы в сцене', body: 'Сравни две поверхности с разной шероховатостью.', tag_ids: [art] },
      { title: 'Цвет и экспозиция', body: 'Здесь #мир и туман написаны в тексте.' },
    ],
  })
  const [both, onlyWorld, onlyArt, plain] = ids
  const longBody = 'Ночной туман\n\n' + 'Свет проходит сквозь щель. '.repeat(240) + '\n\nДифракция света.'
  const {
    ids: [outside],
  } = await db.rpc('add', {
    generation,
    items: [
      {
        title: 'Другой проект',
        body: longBody,
        tag_ids: [world],
        tag_names: ['Свет', 'Рельеф', 'Камера', 'Проверить'],
      },
    ],
  })
  await db.rpc('addSteps', { plan, ids })
  await db.rpc('done', { plan, id: onlyWorld, done: true })
  const pins = [{ tag: art, color: '#338833' }, { tag: other }, { tag: world, color: '#cc3333' }]
  const { id: board } = await db.rpc('saveBoard', {
    generation,
    board_format: 4,
    scope: 0,
    name: 'Проект',
    scene: {
      nodes: [{ id: 'a', kind: 'note', text: 'Палитра', x: 0, y: 0, w: 240, h: 116, tagIds: [art, world] }],
      edges: [],
      pins,
    },
  })
  const scene = async () => (await db.rpc('board', { generation, id: board })).scene
  const steps = async () =>
    (await state()).steps.filter((step) => step.plan === plan).map((st) => [st.item, st.done])
  const tagsOf = async (id) =>
    (await state()).itemTags
      .filter(([item]) => item === id)
      .map(([, tag]) => tag)
      .sort((a, b) => a - b)
  browser = await launchBrowser()
  page = await browser.newPage({
    locale: 'ru-RU',
    colorScheme: 'light',
    viewport: { width: 1280, height: 800 },
    reducedMotion: 'reduce',
  })
  page.setDefaultTimeout(5800)
  page.on('pageerror', (error) => errors.push(error.message))
  await page.route(/^https?:\/\/(?!127\.0\.0\.1:)/, (route) => route.abort('blockedbyclient'))
  await page.addInitScript(() => {
    localStorage.setItem('polka.language', 'ru')
    localStorage.setItem('polka.shortcuts', JSON.stringify({ tags: 'Shift+KeyY' }))
  })
  const key = (value) => page.keyboard.press(value)
  const button = (name, root = page) => root.getByRole('button', { name, exact: true })
  const option = (name, root = page) => root.getByRole('option', { name, exact: true })
  const card = (id) => page.locator('[data-itemid="' + id + '"] .material-body')
  const dialog = page.locator('[role=dialog][data-slot=dialog-content]').last()
  const popup = page.locator('[data-slot=popover-content]')
  const filter = button('Фильтр по тегам')
  async function expectCards(expected) {
    await page.waitForFunction((ids) => {
      const actual = Array.from(document.querySelectorAll('.material[data-itemid]')).map((el) =>
        Number(el.dataset.itemid)
      )
      return ids.length === actual.length && ids.every((id) => actual.includes(id))
    }, expected)
  }
  await page.goto(db.url)
  const drawer = page.locator('.desktop-drawer')
  const search = page.locator('.quick-search input')
  // The text match is past the end of the shelf excerpt. Expanding the
  // compact set of tags must retain keyboard focus and the full note.
  await card(outside).waitFor()
  await key('ControlOrMeta+k')
  await search.fill('#Мир дифракция')
  await expectCards([outside])
  await card(outside).click()
  await dialog.locator('.detail-text').filter({ hasText: 'Дифракция света.' }).waitFor()
  assert.equal(await dialog.locator('.tag-chip').count(), 4)
  await button('Ещё 1', dialog).press('Enter')
  await dialog.locator('.tag-chip:focus').waitFor()
  assert.equal(await dialog.locator('.tag-chip').count(), 5)
  await button('Свернуть', dialog).click()
  await button('Изменить', dialog).click()
  await button('Снять тег «Проверить»', dialog).click()
  await button('Сохранить', dialog).click()
  await button('Изменить', dialog).waitFor()
  assert.equal((await state()).items.find((item) => item.id === outside).body, longBody)
  assert.equal((await tagsOf(outside)).length, 4)
  await key('Escape')
  await dialog.waitFor({ state: 'hidden' })
  await button('Закрыть поиск').click()
  await button('Практика освещения', drawer).click()
  await expectCards(ids)
  await card(both).locator('..').locator('.tag-summary').waitFor()
  await card(both).click({ modifiers: ['ControlOrMeta'] })
  await card(onlyWorld).click({ modifiers: ['ControlOrMeta'] })
  await key('Shift+y')
  await dialog.getByText('1 / 2', { exact: true }).waitFor()
  await option('3D графика', dialog).click()
  await dialog.getByText('Изменения затронут 1 из 2').waitFor()
  await shot('tags-bulk-light')
  await button('Применить', dialog).click()
  await dialog.waitFor({ state: 'hidden' })
  assert.deepEqual(await tagsOf(onlyWorld), [world, art])
  assert.equal(await page.locator('.material.selected').count(), 2)
  await button('Теги', page.locator('.shelf-selection')).click()
  await button('Снять', dialog).click()
  await option('3D графика', dialog).click()
  await dialog.getByText('Изменения затронут 2 из 2').waitFor()
  await key('Escape')
  await dialog.waitFor({ state: 'hidden' })
  assert.deepEqual(await tagsOf(onlyWorld), [world, art])
  assert.deepEqual(await tagsOf(both), [world, art])
  // Return to the shelf before Escape: the restored toolbar button can own
  // a tooltip, whose first Escape dismisses only the tooltip, not selection.
  await card(onlyWorld).focus()
  await page.getByRole('tooltip').waitFor({ state: 'hidden' })
  await key('Escape')
  await page.waitForFunction(() => !document.querySelector('.material.selected'))
  await card(onlyWorld).click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'Теги', exact: true }).click()
  await button('Снять', dialog).click()
  await option('3D графика', dialog).click()
  await button('Применить', dialog).click()
  await dialog.waitFor({ state: 'hidden' })
  assert.deepEqual(await tagsOf(onlyWorld), [world])
  assert.deepEqual(await tagsOf(both), [world, art])

  await filter.click()
  await option('Мир', popup).click()
  await expectCards([both, onlyWorld])
  await option('3D графика', popup).click()
  await expectCards([both, onlyWorld, onlyArt])
  await button('Все', popup).click()
  await expectCards([both])
  await shot('tags-filter-light')
  await button('Без тегов', popup).click()
  await expectCards([plain])
  await button('Сбросить', popup).click()
  await button('Готово', popup).click()
  await popup.waitFor({ state: 'hidden' })
  await expectCards(ids)

  // Filtering hides selected cards from bulk operations, then restores the
  // selection if the user hasn't made a different choice.
  await card(onlyWorld).click({ modifiers: ['ControlOrMeta'] })
  await card(onlyArt).click({ modifiers: ['ControlOrMeta'] })
  await filter.click()
  await option('Мир', popup).click()
  await button('Готово', popup).click()
  await popup.waitFor({ state: 'hidden' })
  await expectCards([both, onlyWorld])
  for (const [label, mode] of [
    ['Список', 'list'],
    ['Галерея', 'gallery'],
    ['Полка', 'grid'],
  ]) {
    await button(label, page.locator('.view-toggle')).click()
    await page.locator('.mat-' + mode + ' .selected[data-itemid="' + onlyWorld + '"]').waitFor()
    assert.equal(await page.locator('.material.selected').count(), 1)
  }
  await filter.click()
  await button('Сбросить', popup).click()
  await button('Готово', popup).click()
  await popup.waitFor({ state: 'hidden' })
  await expectCards(ids)
  assert.equal(await page.locator('.material.selected').count(), 2)
  await key('Escape')

  // Search can open before the popover's deferred focus restoration finishes.
  await key('ControlOrMeta+k')
  await search.fill('#ми')
  await option('Мир').waitFor()
  await key('Escape')
  await option('Мир').waitFor({ state: 'hidden' })
  assert.equal(await search.inputValue(), '#ми')
  await search.fill('#м')
  await option('Мир').waitFor()
  await key('ArrowDown')
  await key('Enter')
  assert.equal(await search.inputValue(), '#Мир ')
  await search.fill('#Мир туман')
  await expectCards([both, onlyWorld])
  await search.fill('#3D')
  await key('ArrowDown')
  await key('Enter')
  assert.equal(await search.inputValue(), '#"3D графика" ')
  await expectCards([both, onlyArt])
  await key('Escape')
  await search.waitFor({ state: 'hidden' })

  await card(both).click()
  await button('Изменить', dialog).click()
  await button('Добавить тег', dialog).click()
  const field = popup.locator('input')
  await field.fill('Повторить')
  await key('Enter')
  await key('Escape')
  await popup.waitFor({ state: 'hidden' })
  await button('Снять тег «Повторить»', dialog).waitFor()
  await button('Сохранить', dialog).click()
  await button('Повторить', dialog).waitFor()
  const edited = await state()
  assert.equal(edited.items.find((i) => i.id === both).body, body)
  assert.equal((await tagsOf(both)).length, 3)
  await shot('tags-detail-light')
  await button('3D графика', dialog).click()
  await search.waitFor()
  await expectCards([both, onlyArt])
  await button('Закрыть поиск').click()
  await button('Вечерняя практика', drawer).click()
  const rows = page.locator('.study-row')
  await rows.nth(3).waitFor()
  const before = await steps()
  await filter.click()
  await option('Другая тема', popup).click()
  await rows.first().waitFor({ state: 'hidden' })
  await button('Сбросить', popup).click()
  await option('3D графика', popup).click()
  await button('Готово', popup).click()
  await popup.waitFor({ state: 'hidden' })
  assert.equal(await rows.count(), 2)
  assert.deepEqual(await steps(), before)
  await key('j')
  await page.locator('.study-main h2').getByText('Материалы в сцене', { exact: true }).waitFor()
  await key('g')
  await page
    .locator('[data-study-item="' + onlyArt + '"]')
    .locator('..')
    .filter({ has: page.locator('[aria-checked=true]') })
    .waitFor()
  assert.deepEqual(await steps(), [
    [both, 0],
    [onlyWorld, 1],
    [onlyArt, 1],
    [plain, 0],
  ])
  await button('Изменить шаг · Материалы в сцене').click()
  await page.getByRole('menuitem', { name: 'Выше', exact: true }).click()
  await rows
    .first()
    .locator('[data-study-item="' + onlyArt + '"]')
    .waitFor()
  assert.deepEqual(await steps(), [
    [onlyArt, 1],
    [onlyWorld, 1],
    [both, 0],
    [plain, 0],
  ])
  await shot('tags-study-light')
  await filter.click()
  await button('Сбросить', popup).click()
  await button('Готово', popup).click()
  await popup.waitFor({ state: 'hidden' })
  await rows.nth(3).waitFor()
  await button('Практика освещения', drawer).click()
  await expectCards(ids)

  await page.setViewportSize({ width: 360, height: 800 })
  await page.emulateMedia({ colorScheme: 'dark' })
  await page.reload()
  await expectCards(ids)
  await filter.click()
  await option('Мир', popup).click()
  await expectCards([both, onlyWorld])
  await shot('tags-filter-phone-dark')
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  await button('Готово', popup).click()
  await popup.waitFor({ state: 'hidden' })
  await key('ControlOrMeta+,')
  const settings = page.locator('.preferences')
  await button('Библиотека', settings).click()
  const editor = page.locator('.tag-dialog')
  await button('Новый тег', settings).click()
  await editor.getByLabel('Название').fill(' #МИР ')
  await editor.getByText('Такой тег уже есть').waitFor()
  assert.ok(await button('Создать', editor).isDisabled())
  await editor.getByLabel('Название').fill('Архитектура')
  await editor.locator('input[type=color]').fill('#536bdb')
  await button('Создать', editor).click()
  await editor.waitFor({ state: 'hidden' })
  await button('Действия · Архитектура', settings).click()
  await page.getByRole('menuitem', { name: 'Изменить тег' }).click()
  await editor.getByLabel('Название').fill('Архитектура и свет')
  await button('Сохранить', editor).click()
  await editor.waitFor({ state: 'hidden' })
  await button('Действия · Мир', settings).click()
  await page.getByRole('menuitem', { name: 'Удалить тег' }).click()
  await button('Удалить', editor).click()
  await editor.waitFor({ state: 'hidden' })
  await settings.getByRole('button', { name: /Корзина · 1/ }).click()
  await button('Восстановить', settings).click()
  await button('Восстановить', editor).click()
  await editor.waitFor({ state: 'hidden' })
  await settings
    .locator('.tag-settings button:focus')
    .waitFor()
    .catch(async (error) => {
      console.error(
        'Tag restore focus:',
        await page.evaluate(() => document.activeElement?.outerHTML.slice(0, 800))
      )
      throw error
    })
  assert.ok((await tagsOf(both)).includes(world))
  await button('Действия · 3D графика', settings).click()
  await page.getByRole('menuitem', { name: 'Объединить теги' }).click()
  await button('Выбрать тег', editor).click()
  await option('Мир', popup).click()
  await editor.getByText('Повторяющихся связей · 1').waitFor()
  await editor.getByText('Повторяющихся закреплений · 1').waitFor()
  await editor.getByText('Блоки и связи на досках · 1').waitFor()
  await editor.getByText('Закреплений с разными цветами · 1').waitFor()
  await editor.getByText(/Цвета различаются/).waitFor()
  await editor.locator('.tag-select:focus').waitFor()
  assert.ok((await tagsOf(both)).includes(art))
  await shot('tags-merge-phone-dark')
  await button('Отмена', editor).click()
  await editor.waitFor({ state: 'hidden' })
  assert.ok((await tagsOf(both)).includes(art))
  assert.deepEqual((await scene()).pins, pins)
  await button('Действия · 3D графика', settings).click()
  await page.getByRole('menuitem', { name: 'Объединить теги' }).click()
  await button('Выбрать тег', editor).click()
  await option('Мир', popup).click()
  await button('Объединить', editor).click()
  await editor.waitFor({ state: 'hidden' })
  assert.deepEqual(await tagsOf(onlyArt), [world])
  assert.ok(!(await tagsOf(both)).includes(art))
  assert.equal((await tagsOf(both)).filter((id) => id === world).length, 1)
  const merged = await scene()
  assert.deepEqual(merged.pins, [pins[2], pins[1]])
  assert.deepEqual(merged.nodes[0].tagIds, [world])

  // A concurrent assignment must not be overwritten by a stale editor,
  // even when that editor has started with zero tags.
  await page.reload()
  await expectCards(ids)
  await card(plain).click()
  await button('Изменить', dialog).click()
  await button('Добавить тег', dialog).click()
  await field.fill('Только в черновике')
  await key('Enter')
  await button('Готово', popup).click()
  await popup.waitFor({ state: 'hidden' })
  await db.rpc('setMaterialTags', { generation, ids: [plain], mode: 'add', tag_ids: [world] })
  await button('Сохранить', dialog).click()
  await page.getByText('Теги изменились в другом окне. Обновите полку', { exact: true }).waitFor()
  await button('Снять тег «Только в черновике»', dialog).waitFor()
  assert.deepEqual(await tagsOf(plain), [world])
  assert.ok(!(await state()).tags.some((tag) => tag.name === 'Только в черновике'))
  assert.deepEqual(errors, [])
  console.log(
    'Tags: mixed assignments, scoped filters, search, editor, queue, trash, restore and merge passed'
  )
  await page.close()
  await checkLocalizedLayouts()
  assert.deepEqual(errors, [])
} catch (error) {
  if (page && !page.isClosed()) await shot('tags-error')
  if (errors.length) console.error(errors)
  throw error
} finally {
  await browser?.close()
  await db.stop()
}
